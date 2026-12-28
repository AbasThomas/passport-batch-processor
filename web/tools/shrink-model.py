import onnx,numpy as np,os
from onnx import numpy_helper as H,helper as h,TensorProto as T
m=onnx.load('u2net_human_seg.onnx');g=m.graph;new=[];keep=[];nodes=[]
for t in g.initializer:
    a=H.to_array(t)
    if a.dtype==np.float32 and a.size>2000:
        s=np.abs(a).reshape(a.shape[0],-1).max(1).reshape(-1,*[1]*(a.ndim-1))/127;s[s==0]=1e-9
        new+=[H.from_array(np.clip(np.rint(a/s),-127,127).astype(np.int8),t.name+'_q'),H.from_array(s.astype(np.float32),t.name+'_s')]
        nodes+=[h.make_node('Cast',[t.name+'_q'],[t.name+'_f'],to=T.FLOAT),h.make_node('Mul',[t.name+'_f',t.name+'_s'],[t.name])]
    else: keep.append(t)
done={n.output[0] for n in nodes}|{i.name for i in keep}
ins=[i for i in g.input if i.name not in done]
del g.initializer[:];g.initializer.extend(keep+new);old=list(g.node);del g.node[:];g.node.extend(nodes+old);del g.input[:];g.input.extend(ins)
onnx.save(m,'hs_c8.onnx');print(os.path.getsize('hs_c8.onnx')/1e6)
