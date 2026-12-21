package cl.iberfit.m26.wear.experience;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

/** Guided uncertainty ledger. Existing native Keystore key supplied by owner;
 * separate AAD domain, no plaintext operation data, no automatic provisioning.
 * Single operation across scopes, no eviction, no release on timeout or disconnect.
 * Calls must run on the serialized disk worker, NOT on the UI/GMS callback.
 */
public final class WearGuidedWatchLedger implements WearGuidedWatchLane.OperationFence {
    private static final Object PROCESS_LOCK=new Object();
    private static final int LIMIT=4096, MAX=LIMIT*175+64;
    private static final byte[] MAGIC={'I','B','G','1'};
    private final String account,client;
    private final Path root,file,lock;
    private final Supplier<SecretKey> key;
    private final BooleanSupplier authorized;
    private final byte[] aad;
    private static final class Row {
        final String occurrence,session,execution,operation;final int state; // 0 prepared, 1 dispatch uncertain, 2 terminal, 3 canceled before dispatch
        Row(String o,String s,String e,String p,int t){occurrence=o;session=s;execution=e;operation=p;state=t;}
        boolean open(){return state==0||state==1;}
        boolean same(WearGuidedWatchLane.Binding b){return occurrence.equals(b.occurrenceId)&&session.equals(b.sessionId)&&execution.equals(b.executionId);}
        @Override public boolean equals(Object x){if(!(x instanceof Row))return false;Row r=(Row)x;return occurrence.equals(r.occurrence)&&session.equals(r.session)&&execution.equals(r.execution)&&operation.equals(r.operation)&&state==r.state;}
        @Override public int hashCode(){return Objects.hash(occurrence,session,execution,operation,state);}
    }
    public WearGuidedWatchLedger(Path directory,String account,String client,Supplier<SecretKey> key,BooleanSupplier authorized)throws IOException {
        if(directory==null||!Files.isDirectory(directory,LinkOption.NOFOLLOW_LINKS)||!id(account)||!id(client))throw new IllegalArgumentException("GUIDED_LEDGER_SCOPE");
        this.account=account;this.client=client;this.root=directory.toRealPath();this.key=Objects.requireNonNull(key);this.authorized=Objects.requireNonNull(authorized);
        aad=("IBERFIT|wear-guided-watch-ledger|v1|gjztkdwfmunnzhtvxrsu|"+account+"|"+client).getBytes(StandardCharsets.UTF_8);
        String name=hex(sha(aad));file=root.resolve(name+".guided-ledger");lock=root.resolve(name+".guided-lock");
    }
    private static boolean id(String x){return x!=null&&x.matches("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");}
    private static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();}
    private static byte[] sha(byte[] b){try{return MessageDigest.getInstance("SHA-256").digest(b);}catch(GeneralSecurityException e){throw new IllegalStateException(e);}}
    private void guard(){if(!authorized.getAsBoolean())throw new IllegalStateException("GUIDED_LEDGER_AUTHORITY");}
    private void scope(WearGuidedWatchLane.Binding b){if(b==null||!account.equals(b.accountId)||!client.equals(b.clientId))throw new IllegalStateException("GUIDED_LEDGER_SCOPE");}
    private interface Action<T>{T run()throws IOException,GeneralSecurityException;}
    private <T>T locked(Action<T> action){
        synchronized(PROCESS_LOCK){
            guard();if(Files.isSymbolicLink(file)||Files.isSymbolicLink(lock))throw new IllegalStateException("GUIDED_LEDGER_LINK");
            try(FileChannel c=FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
                java.nio.channels.FileLock ignored=c.lock()){guard();T value=action.run();guard();return value;}
            catch(IOException|GeneralSecurityException ex){throw new IllegalStateException("GUIDED_LEDGER_FAILURE",ex);}
        }
    }
    /** Separate durable first-enrollment decision from the account owner.
     * Missing/corrupt ledger on an already enrolled account is never recreated. */
    public void provisionNew(BooleanSupplier claimFirst){
        locked(()->{
            if(Files.exists(file,LinkOption.NOFOLLOW_LINKS)||claimFirst==null||!claimFirst.getAsBoolean())throw new IllegalStateException("GUIDED_LEDGER_ENROLLMENT");
            write(Collections.emptyList());if(!read().isEmpty())throw new IllegalStateException("GUIDED_LEDGER_READBACK");return null;
        });
    }
    private List<Row> read()throws IOException,GeneralSecurityException {
        guard();if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS))throw new IOException("GUIDED_LEDGER_MISSING");
        byte[] raw;
        try(InputStream in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>MAX)throw new IOException("GUIDED_LEDGER_SIZE");out.write(buf,0,n);}raw=out.toByteArray();
        }
        if(raw.length<36||!Arrays.equals(MAGIC,Arrays.copyOfRange(raw,0,4)))throw new IOException("GUIDED_LEDGER_FORMAT");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key.get(),new GCMParameterSpec(128,Arrays.copyOfRange(raw,4,16)));c.updateAAD(aad);
        byte[] plain=c.doFinal(raw,16,raw.length-16);
        try(DataInputStream d=new DataInputStream(new ByteArrayInputStream(plain))){
            int n=d.readInt();if(n<0||n>LIMIT)throw new IOException("GUIDED_LEDGER_COUNT");List<Row> result=new ArrayList<>();
            Set<String> ids=new HashSet<>();int open=0;
            for(int i=0;i<n;i++){Row r=new Row(d.readUTF(),d.readUTF(),d.readUTF(),d.readUTF(),d.readUnsignedByte());
                if(!id(r.occurrence)||!id(r.session)||!id(r.execution)||!id(r.operation)||!ids.add(r.operation)||r.state>3||(r.open()&&++open>1))throw new IOException("GUIDED_LEDGER_ROW");result.add(r);}
            if(d.read()!=-1)throw new IOException("GUIDED_LEDGER_TRAILING");return result;
        }finally{Arrays.fill(plain,(byte)0);}
    }
    private void write(List<Row> rows)throws IOException,GeneralSecurityException {
        guard();if(rows.size()>LIMIT)throw new IOException("GUIDED_LEDGER_FULL");
        byte[] plain;
        try(ByteArrayOutputStream b=new ByteArrayOutputStream();DataOutputStream d=new DataOutputStream(b)){
            d.writeInt(rows.size());for(Row r:rows){d.writeUTF(r.occurrence);d.writeUTF(r.session);d.writeUTF(r.execution);d.writeUTF(r.operation);d.writeByte(r.state);}d.flush();plain=b.toByteArray();
        }
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");byte[] sealed;
        try{c.init(Cipher.ENCRYPT_MODE,key.get());c.updateAAD(aad);sealed=c.doFinal(plain);}finally{Arrays.fill(plain,(byte)0);}
        if(c.getIV()==null||c.getIV().length!=12)throw new IOException("GUIDED_LEDGER_IV");
        byte[] raw=ByteBuffer.allocate(16+sealed.length).put(MAGIC).put(c.getIV()).put(sealed).array();
        if(raw.length>MAX)throw new IOException("GUIDED_LEDGER_SIZE");
        Path temp=Files.createTempFile(root,"guided-",".tmp");
        try{
            try(FileOutputStream out=new FileOutputStream(temp.toFile())){out.write(raw);out.getFD().sync();}
            guard();Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            try(FileChannel dir=FileChannel.open(root,StandardOpenOption.READ)){dir.force(true);}guard();
        }finally{Files.deleteIfExists(temp);}
    }
    public String pending(WearGuidedWatchLane.Binding b){
        scope(b);return locked(()->{for(Row r:read())if(r.open()){if(!r.same(b))throw new IllegalStateException("GUIDED_LEDGER_OTHER_SCOPE_PENDING");return r.operation;}return null;});
    }
    public boolean reserve(WearGuidedWatchLane.Binding b,String op){
        scope(b);if(!id(op))return false;
        return locked(()->{List<Row> rows=read();if(rows.size()>=LIMIT)return false;
            for(Row r:rows)if(r.open()||r.operation.equals(op))return false;
            rows.add(new Row(b.occurrenceId,b.sessionId,b.executionId,op,0));write(rows);if(!read().equals(rows))throw new IOException("GUIDED_LEDGER_READBACK");return true;});
    }
    public boolean markDispatched(WearGuidedWatchLane.Binding b,String op){
        scope(b);if(!id(op))return false;return transition(b,op,0,1);
    }
    /** Explicit UI recovery only. A durable PREPARED row proves no call to
     * send was admitted. DISPATCHED, unknown, and terminal rows cannot cancel. */
    public boolean cancelPrepared(WearGuidedWatchLane.Binding b,String op){
        scope(b);if(!id(op))return false;return transition(b,op,0,3);
    }
    private boolean transition(WearGuidedWatchLane.Binding b,String op,int from,int to){
        return locked(()->{List<Row> rows=read();for(int i=0;i<rows.size();i++){
            Row r=rows.get(i);if(r.state==from&&r.operation.equals(op)&&r.same(b)){
                rows.set(i,new Row(r.occurrence,r.session,r.execution,r.operation,to));write(rows);
                if(!read().equals(rows))throw new IOException("GUIDED_LEDGER_READBACK");return true;
            }}return false;});
    }
    /** Only the trusted owner can supply independent canonical snapshot/readback
     * acceptance by the original guided reducer. Transport ACK is not acceptance.
     * No public route should invoke this. The proof callback must not do IO. */
    public boolean settle(WearGuidedWatchLane.Binding b,String op,BooleanSupplier confirmedByCanonicalReducer){
        scope(b);if(!id(op)||confirmedByCanonicalReducer==null)return false;
        return locked(()->{List<Row> rows=read();for(int i=0;i<rows.size();i++){
            Row r=rows.get(i);if(r.state==1&&r.operation.equals(op)&&r.same(b)){
                if(!confirmedByCanonicalReducer.getAsBoolean())return false;
                rows.set(i,new Row(r.occurrence,r.session,r.execution,r.operation,2));write(rows);
                if(!read().equals(rows))throw new IOException("GUIDED_LEDGER_READBACK");return true;
            }}return false;});
    }
}
