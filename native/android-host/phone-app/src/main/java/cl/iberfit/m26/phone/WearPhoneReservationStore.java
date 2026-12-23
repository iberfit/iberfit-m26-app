package cl.iberfit.m26.phone;

import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** One immutable encrypted signed envelope per activity; no unverified reset,
 * overwrite, or deletion. Call before consuming a PHONE reservation. Separate
 * AAD/key purpose from the original workout spool. No network or UI thread. */
public final class WearPhoneReservationStore {
    private static final Object LANE = new Object();
    private final Path root, file, lock;
    private final SecretKey key;
    private final byte[] aad;
    private final BooleanSupplier current;
    public WearPhoneReservationStore(Path directory, String scopeDigest, String activity,
                                    SecretKey key, BooleanSupplier current) throws IOException {
        if (scopeDigest == null || !scopeDigest.matches("[0-9a-f]{64}") ||
            activity == null || !activity.matches("[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}") ||
            key == null || current == null || !Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS) ||
            Files.isSymbolicLink(directory)) throw new IllegalArgumentException("WX_PHONE_RESERVATION_CONFIG");
        this.root=directory.toRealPath(); this.key=key; this.current=current;
        String name="phone-reservation-v1-"+scopeDigest+"-"+activity;
        this.file=root.resolve(name); this.lock=root.resolve(name+".lock");
        this.aad=("IBERFIT|phone-reservation|v1|"+scopeDigest+"|"+activity).getBytes(StandardCharsets.US_ASCII);
    }
    private void guard() throws IOException {
        if (!current.getAsBoolean() || Files.isSymbolicLink(file) || Files.isSymbolicLink(lock))
            throw new IOException("WX_PHONE_RESERVATION_AUTHORITY");
    }
    private byte[] readLocked() throws Exception {
        guard();
        if (Files.notExists(file,LinkOption.NOFOLLOW_LINKS)) return null;
        if (!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)) throw new IOException("WX_PHONE_RESERVATION_FILE");
        byte[] raw;
        try(java.io.InputStream in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS);
            ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            byte[] b=new byte[256];int n;
            while((n=in.read(b))!=-1){if(out.size()+n>1024)throw new IOException("WX_PHONE_RESERVATION_SIZE");out.write(b,0,n);}
            raw=out.toByteArray();
        }
        if(raw.length<29)throw new IOException("WX_PHONE_RESERVATION_SIZE");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Arrays.copyOfRange(raw,0,12)));
        cipher.updateAAD(aad);byte[] plain=cipher.doFinal(raw,12,raw.length-12);
        try{guard();return plain;}catch(Exception e){Arrays.fill(plain,(byte)0);throw e;}
    }
    public byte[] read() throws Exception {
        synchronized(LANE){guard();try(FileChannel channel=FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
            java.nio.channels.FileLock held=channel.lock()){ return readLocked(); }}
    }
    /** Exact retries are allowed; a different or unreadable envelope blocks. */
    public boolean bind(byte[] canonicalEnvelope) throws Exception {
        if(canonicalEnvelope==null||canonicalEnvelope.length<1||canonicalEnvelope.length>900)throw new IllegalArgumentException("WX_PHONE_RESERVATION_SIZE");
        byte[] value=canonicalEnvelope.clone();
        try{synchronized(LANE){guard();try(FileChannel channel=FileChannel.open(lock,StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS);
            java.nio.channels.FileLock held=channel.lock()){
            byte[] old=readLocked();
            if(old!=null){try{return Arrays.equals(old,value);}finally{Arrays.fill(old,(byte)0);}}
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key);cipher.updateAAD(aad);
            if(cipher.getIV().length!=12)throw new IOException("WX_PHONE_RESERVATION_IV");
            byte[] raw=cipher.doFinal(value);Path tmp=Files.createTempFile(root,"phone-reservation-",".tmp");
            try{
                try(FileOutputStream out=new FileOutputStream(tmp.toFile())){out.write(cipher.getIV());out.write(raw);out.getFD().sync();}
                guard();if(!Files.notExists(file,LinkOption.NOFOLLOW_LINKS))throw new IOException("WX_PHONE_RESERVATION_EXISTS");
                Files.move(tmp,file,StandardCopyOption.ATOMIC_MOVE);
                try(FileChannel dir=FileChannel.open(root,StandardOpenOption.READ)){dir.force(true);}
                guard();byte[] stored=readLocked();try{return Arrays.equals(stored,value);}finally{if(stored!=null)Arrays.fill(stored,(byte)0);}
            }finally{Files.deleteIfExists(tmp);}
        }}}finally{Arrays.fill(value,(byte)0);}
    }
}
