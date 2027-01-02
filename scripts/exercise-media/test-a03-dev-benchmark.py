import base64, importlib.util, io, tempfile, unittest, tarfile
from pathlib import Path
from PIL import Image
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location("bench",HERE/"a03-dev-benchmark.py")
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
KEY=b"x"*32
class Response:
    def __init__(self,status,payload):self.status_code=status;self.payload=payload
    def json(self):return self.payload
class Session:
    def __init__(self, replies):self.replies=iter(replies);self.calls=[]
    def post(self,url,**kw):
        self.calls.append((url,kw))
        return next(self.replies)
def success(color="green"):
    b=io.BytesIO();Image.new("RGB",(m.WIDTH,m.HEIGHT),color).save(b,format="PNG")
    return Response(200,{"success":True,"result":{"image":base64.b64encode(b.getvalue()).decode()}})
class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.refs=m.prepare(HERE.parent.parent)
    def test_real_source(self):
        self.assertEqual(set(self.refs),{"Inicio","Final"})
        self.assertNotEqual(m.sha(self.refs["Inicio"]),m.sha(self.refs["Final"]))
        for data in self.refs.values():self.assertEqual(Image.open(io.BytesIO(data)).size,(320,346))
        self.assertEqual(m.ESTIMATED_NEURONS,5250)
    def test_two_and_decryption(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);sess=Session([success(),success("blue")]);m.generate(self.refs,p,"dummy",KEY,sess,free_confirmed=True)
            self.assertEqual(len(sess.calls),2)
            for name,(_,kw) in zip(("Inicio","Final"),sess.calls):
                self.assertFalse(kw["allow_redirects"]);self.assertEqual(kw["data"]["steps"],"20")
                raw=(p/(name+".enc")).read_bytes()
                plain=AESGCM(KEY).decrypt(raw[:12],raw[28:]+raw[12:28],None)
                with tarfile.open(fileobj=io.BytesIO(plain),mode="r:gz") as tar:self.assertEqual(tar.getnames(),[name+".png"])
    def test_partial_and_stop(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);sess=Session([success(),Response(400,{"errors":[{"code":3030}]})])
            with self.assertRaisesRegex(RuntimeError,"STOP"):m.generate(self.refs,p,"dummy",KEY,sess,free_confirmed=True)
            self.assertEqual(len(sess.calls),2);self.assertEqual([x.name for x in p.iterdir()],["Inicio.enc"])
    def test_first_failure_no_second(self):
        with tempfile.TemporaryDirectory() as t:
            sess=Session([Response(429,{"errors":[{"code":3036}]})])
            with self.assertRaises(RuntimeError):m.generate(self.refs,Path(t),"dummy",KEY,sess,free_confirmed=True)
            self.assertEqual(len(sess.calls),1)
    def test_free_gated(self):
        with tempfile.TemporaryDirectory() as t:
            sess=Session([])
            with self.assertRaisesRegex(ValueError,"FREE_PLAN"):m.generate(self.refs,Path(t),"dummy",KEY,sess,free_confirmed=False)
            self.assertEqual(sess.calls,[])
    def test_existing_no_overwrite(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t);(p/"Final.enc").write_bytes(b"keep");sess=Session([])
            with self.assertRaisesRegex(ValueError,"OUTPUT_ALREADY_EXISTS"):m.generate(self.refs,p,"dummy",KEY,sess,free_confirmed=True)
            self.assertEqual(sess.calls,[]);self.assertEqual((p/"Final.enc").read_bytes(),b"keep")
if __name__=="__main__":unittest.main()
