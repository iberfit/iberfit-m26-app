package cl.iberfit.m26.wear.experience;

import java.nio.*;
import java.nio.charset.*;
import java.util.Arrays;

/** Transport framing only, NOT an authorization proof. JSON stays with CP31 host. */
public final class WearGuidedEnvelope {
    public static final String REQUEST_PATH="/iberfit/guided/v1/request";
    public static final String REPLY_PATH="/iberfit/guided/v1/reply";
    public static final int REQUEST_MAX=4096, REPLY_MAX=8192;
    private static final int HEAD=41;
    private static final String ID="[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
    private WearGuidedEnvelope(){}
    public static final class Frame {
        public final String channel, body;
        private Frame(String channel,String body){this.channel=channel;this.body=body;}
    }
    public static byte[] encode(String channel,String body,boolean reply){
        if(channel==null||!channel.matches(ID)||body==null||body.isEmpty()||body.length()>(reply?REPLY_MAX:REQUEST_MAX))return null;
        try{
            ByteBuffer b=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).encode(CharBuffer.wrap(body));
            if(b.remaining()>(reply?REPLY_MAX:REQUEST_MAX))return null;
            byte[] header=("WG1|"+channel+"|").getBytes(StandardCharsets.US_ASCII), out=Arrays.copyOf(header,HEAD+b.remaining());
            b.get(out,HEAD,b.remaining());return out;
        }catch(CharacterCodingException failure){return null;}
    }
    public static Frame decode(byte[] raw,boolean reply){
        if(raw==null||raw.length<=HEAD||raw.length>HEAD+(reply?REPLY_MAX:REQUEST_MAX))return null;
        if(raw[0]!='W'||raw[1]!='G'||raw[2]!='1'||raw[3]!='|'||raw[40]!='|')return null;
        String channel=new String(raw,4,36,StandardCharsets.US_ASCII);
        if(!channel.matches(ID))return null;
        try{
            String body=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(raw,HEAD,raw.length-HEAD)).toString();
            return new Frame(channel,body);
        }catch(CharacterCodingException failure){return null;}
    }
}
