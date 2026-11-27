"""Loopback-only, single-request CPU inference over pinned local model files."""
import argparse
import hashlib
import json
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_SHA = '0fab87142e3eb1fcacb881f8282e7473e62ad66920c347b81f088da6fda2da37'
TOKENIZER_SHA = '7d27c493c729a66ecefc837280b05d948b1ed50d130eebdbf911b1b36cf38ed7'
METRICS = ('latency', 'errors', 'cpu')
def verify(path, expected):
    with open(path,'rb') as source:
        if hashlib.file_digest(source,'sha256').hexdigest()!=expected:
            raise ValueError('Local artifact digest mismatch')

class Decoder:
    def __init__(self, weights, tokenizer):
        start=time.monotonic()
        verify(weights,MODEL_SHA)
        verify(tokenizer,TOKENIZER_SHA)
        self.tokenizer=Tokenizer.from_file(str(tokenizer))
        opt=ort.SessionOptions()
        opt.intra_op_num_threads=2
        opt.inter_op_num_threads=1
        self.session=ort.InferenceSession(str(weights),opt,providers=['CPUExecutionProvider'])
        self.token=[self.tokenizer.encode(str(i),add_special_tokens=False).ids for i in range(4)]
        if any(len(ids)!=1 for ids in self.token):
            raise ValueError('Choices must be single tokens')
        self.empty={x.name:np.empty((1,3,0,64),dtype=np.float32) for x in self.session.get_inputs() if x.name.startswith('past_key_values.')}
        self.load_ms=1000*(time.monotonic()-start)

    def select(self,rows):
        if not isinstance(rows,list) or not 1<=len(rows)<=3 or any(
            set(r)!= {'metric','run'} or r['metric'] not in METRICS or type(r['run']) is not int or not 2<=r['run']<=24 for r in rows):
            raise ValueError('Bad evidence')
        if len({r['metric'] for r in rows})!=len(rows):
            raise ValueError('Duplicate metric')
        # Return a single permitted token. The verifier independently rechecks actual observations in TS.
        start=time.monotonic()
        facts='\n'.join(f"{i}. {r['metric']}: {r['run']} consecutive high samples" for i,r in enumerate(rows,1))
        prompt=("<|im_start|>system\nSelect the longest active breach for a read-only investigation. "
                "Answer with its number. Answer 0 if tied.<|im_end|>\n<|im_start|>user\n"+facts+
                "\nWhich number?<|im_end|>\n<|im_start|>assistant\n")
        ids=np.asarray([self.tokenizer.encode(prompt,add_special_tokens=False).ids],dtype=np.int64)
        inputs={**self.empty,'input_ids':ids,'attention_mask':np.ones_like(ids),'position_ids':np.arange(ids.shape[1],dtype=np.int64)[None,:]}
        logits=self.session.run(['logits'],inputs)[0][0,-1]
        choice=int(np.argmax([logits[self.token[i][0]] for i in range(len(rows)+1)]))
        return {'choice':rows[choice-1]['metric'] if choice else 'abstain','modelMs':round(1000*(time.monotonic()-start),3)}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--weights',type=Path,required=True)
    parser.add_argument('--tokenizer',type=Path,required=True)
    parser.add_argument('--port',type=int,required=True)
    args=parser.parse_args()
    decoder=Decoder(args.weights,args.tokenizer)
    class Handler(BaseHTTPRequestHandler):
        def reply(self,code,data):
            message=json.dumps(data).encode()
            self.send_response(code); self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(message))); self.end_headers(); self.wfile.write(message)
        def do_GET(self):
            if self.path!='/health': return self.reply(404,{})
            self.reply(200,{'model':'SmolLM2-135M-Instruct-ONNX-int8','sha256':MODEL_SHA,'loadMs':decoder.load_ms,'provider':'CPUExecutionProvider'})
        def do_POST(self):
            size=int(self.headers.get('Content-Length','0'))
            if self.path!='/rank' or not 0<size<=1024: return self.reply(400,{})
            try: self.reply(200,decoder.select(json.loads(self.rfile.read(size))['rows']))
            except (ValueError, KeyError, TypeError): self.reply(400,{})
        def log_message(self,*args): pass
    HTTPServer(('127.0.0.1',args.port),Handler).serve_forever()
if __name__=='__main__': main()
