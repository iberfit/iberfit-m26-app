package cl.iberfit.m26.phone;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.Callable;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import javax.crypto.SecretKey;

/** Durable, per-activity PHONE lifecycle. All intent, grant, terminal latch,
 * signature and receipt mutations use the SAME file lock. No network or UI
 * calls while held. Store keys are scoped by purpose; existing CP25 intent
 * and grant names/AAD remain byte-compatible. */
public final class WearPhoneRecoveryLedger {
    private static final Object PROCESS = new Object();
    private final Path lock;
    private final BooleanSupplier current;
    private final WearPhoneReservationStore intent, grant, latch, proof, receipt;

    public WearPhoneRecoveryLedger(Path directory, String project, String account, String client,
            String device, String activity, Function<String,SecretKey> keys, BooleanSupplier current) throws Exception {
        if(directory==null || current==null || keys==null || !Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)
            || Files.isSymbolicLink(directory) || !project.matches("[a-z0-9]{20}") ||
            !account.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}") ||
            !client.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}") ||
            !device.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("WX_PHONE_LEDGER_CONFIG");
        Path root=directory.toRealPath(); this.current=current;
        String prefix="IBERFIT|phone-reservation-scope|v1|"+project+"|"+account+"|"+client+"|"+device+"|";
        this.intent=store(root,prefix,"intent",activity,keys,current);
        this.grant=store(root,prefix,"grant",activity,keys,current);
        this.latch=store(root,prefix,"terminal-latch",activity,keys,current);
        this.proof=store(root,prefix,"terminal-proof",activity,keys,current);
        this.receipt=store(root,prefix,"server-receipt",activity,keys,current);
        this.lock=root.resolve("phone-lifecycle-v1-"+sha(prefix+"lane")+"-"+activity+".lock");
    }
    private static WearPhoneReservationStore store(Path root,String prefix,String purpose,String activity,
            Function<String,SecretKey> keys,BooleanSupplier current)throws Exception {
        String scope=sha(prefix+purpose);
        return new WearPhoneReservationStore(root,scope,activity,keys.apply(scope),current);
    }
    private static String sha(String text)throws Exception {
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.US_ASCII));
        StringBuilder out=new StringBuilder();for(byte b:hash)out.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
        return out.toString();
    }
    private void guard()throws IOException{
        if(!current.getAsBoolean()||Files.isSymbolicLink(lock))throw new IOException("WX_PHONE_LEDGER_AUTHORITY");
    }
    private <T>T locked(Callable<T> op)throws Exception{
        synchronized(PROCESS){
            guard();
            try(FileChannel c=FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
                FileLock held=c.lock()){
                guard();T result=op.call();guard();return result;
            }
        }
    }
    private static boolean same(byte[] a,byte[] b){return a!=null&&b!=null&&Arrays.equals(a,b);}
    private boolean open()throws Exception{return latch.read()==null&&proof.read()==null&&receipt.read()==null;}
    private boolean terminalCompatible(byte[] t)throws Exception{
        byte[] old=latch.read();return old==null?proof.read()==null&&receipt.read()==null:same(old,t);
    }
    public boolean beginIntent(byte[] value)throws Exception{
        final byte[] v=value.clone();
        return locked(()->open()&&grant.read()==null&&intent.bind(v)&&same(intent.read(),v));
    }
    public boolean bindGrant(byte[] originalIntent,byte[] envelope)throws Exception{
        final byte[] i=originalIntent.clone(),g=envelope.clone();
        return locked(()->open()&&same(intent.read(),i)&&grant.bind(g)&&same(grant.read(),g));
    }
    /** Native global sensor lease is held by caller; no sensor registration in callback. */
    public boolean consumeGrant(byte[] envelope,BooleanSupplier consume)throws Exception{
        final byte[] g=envelope.clone();
        return locked(()->open()&&intent.read()!=null&&same(grant.read(),g)&&consume.getAsBoolean()&&open());
    }
    public boolean activeGrant(byte[] envelope)throws Exception{
        final byte[] g=envelope.clone();
        return locked(()->open()&&same(grant.read(),g));
    }
    /** Cancellation may win only before any grant is durably bound. The latch
     * blocks a network response that arrives later, including after restart. */
    public boolean latchCancel(byte[] originalIntent,byte[] terminal,BooleanSupplier idle,BooleanSupplier noCheckpoint)throws Exception{
        final byte[] i=originalIntent.clone(),t=terminal.clone();
        return locked(()->same(intent.read(),i)&&grant.read()==null&&idle.getAsBoolean()&&noCheckpoint.getAsBoolean()
            &&terminalCompatible(t)&&latch.bind(t)&&same(latch.read(),t)&&idle.getAsBoolean()&&noCheckpoint.getAsBoolean());
    }
    /** Bound recovery and completion use a single immutable terminal latch;
     * neither can cross the other. Idle means actual service stop under the
     * global sensor lease, not UI visibility. */
    public boolean latchBound(byte[] envelope,byte[] terminal,BooleanSupplier idle)throws Exception{
        final byte[] g=envelope.clone(),t=terminal.clone();
        return locked(()->intent.read()!=null&&same(grant.read(),g)&&idle.getAsBoolean()
            &&terminalCompatible(t)&&latch.bind(t)&&same(latch.read(),t)&&idle.getAsBoolean());
    }
    public byte[] readIntent()throws Exception{return locked(intent::read);}
    public byte[] readGrant()throws Exception{return locked(grant::read);}
    public byte[] readLatch()throws Exception{return locked(latch::read);}
    public byte[] readProof()throws Exception{return locked(proof::read);}
    public byte[] readReceipt()throws Exception{return locked(receipt::read);}
    /** Persist exact DER signature before first upload; retry returns identical
     * proof even when ECDSA signer is nondeterministic. */
    public byte[] sealProof(byte[] terminal,Callable<byte[]> signer)throws Exception{
        final byte[] t=terminal.clone();
        return locked(()->{
            if(!same(latch.read(),t))throw new IOException("WX_PHONE_LEDGER_TERMINAL");
            byte[] existing=proof.read();
            if(existing!=null)return existing;
            if(receipt.read()!=null)throw new IOException("WX_PHONE_LEDGER_MISSING_PROOF");
            byte[] signed=signer.call();
            if(signed==null||!proof.bind(signed)||!same(proof.read(),signed))
                throw new IOException("WX_PHONE_LEDGER_PROOF");
            return signed.clone();
        });
    }
    /** Caller already independently verified receipt. Preserve prior receipt
     * bytes rather than replacing a valid randomized signature. */
    public byte[] rememberReceipt(byte[] terminal,byte[] confirmed)throws Exception{
        final byte[] t=terminal.clone(),r=confirmed.clone();
        return locked(()->{
            if(!same(latch.read(),t)||proof.read()==null)throw new IOException("WX_PHONE_LEDGER_TERMINAL");
            byte[] existing=receipt.read();if(existing!=null)return existing;
            if(!receipt.bind(r)||!same(receipt.read(),r))throw new IOException("WX_PHONE_LEDGER_RECEIPT");
            return r;
        });
    }
}
