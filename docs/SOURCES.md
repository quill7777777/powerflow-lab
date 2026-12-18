# 数据核对说明

## 输入与约定

两个算例都取自 MATPOWER 8.1。页面采用教学中常见的 “IEEE 9” 简称，更精确的称呼是 WSCC 3 机 9 节点系统。14 节点来自 IEEE 标准测试系统的 CDF 数据。图上坐标是为阅读方便绘制的示意布局。

| 原文件 | 原始字节 SHA-256 |
| --- | --- |
| [case9.m](https://raw.githubusercontent.com/MATPOWER/matpower/8.1/data/case9.m) | `ee50fc7bf9f6019c0f3a3bc94d20978cc667b08f695dc725d00dbd998b358623` |
| [case14.m](https://raw.githubusercontent.com/MATPOWER/matpower/8.1/data/case14.m) | `2ffc4e1b734ae6c5e92dbe68b4e36010ed695a4bbcc4d065c74c4fbc39fcf3c1` |

对照 [MATPOWER caseformat](https://matpower.org/doc/ref-manual/legacy/functions/caseformat.html)，下表列号从 1 开始。两个系统基准都是 100 MVA，原始机组与支路均投运，相移均为零。

| src/cases.js | 取列 | 含义 |
| --- | --- | --- |
| buses | bus 1–6 | 编号，类型，Pd，Qd，Gs，Bs |
| generators | gen 1、2、4、5、6 | 节点，Pg，Qmax，Qmin，Vg |
| branches | branch 1–5、9 | 首端，末端，r，x，b，变比 |

保留负负荷与并联元件的符号。例如 14 节点的 4 号 Qd 为 −3.9 Mvar，9 号 Bs 为 19 Mvar。发电为正注入，支路各端按从母线注入支路为正。发电机表给定的 Vg 用于 PV 和平衡节点。PQ 从 1 pu 平启动，所有初始角为 0，求解器不读输入表中的已知潮流解。

## 公开标准解

- 9 节点采用 [MATPOWER 8.1 测试数据 soln9_pf_vg.mat](https://raw.githubusercontent.com/MATPOWER/matpower/8.1/lib/t/soln9_pf_vg.mat)，SHA-256 为 `379ca1a79c3c5f68c1a43db3a307466021912818c8664a7bbb736f4522df15a5`。原测试 [t_pf_ac.m](https://github.com/MATPOWER/matpower/blob/8.1/lib/t/t_pf_ac.m#L120-L131) 设置 Vg 为 1.04、1.025、1.025 pu。[t_case9_pf.m](https://github.com/MATPOWER/matpower/blob/8.1/lib/t/t_case9_pf.m) 使用非连续编号 30。提取时把该节点及支路端点的 30 一致映射回 case9 的 3。两版平衡机有功下限不同，常规潮流不施加该约束。
- 14 节点采用 [pandapower 已求解的转换测试 case14.json](https://raw.githubusercontent.com/e2nIEE/pandapower/9860f086ccfa9b3a578b5a7c5c6a536e832fa183/test/converter/ppc_testgrids/case14.json)，SHA-256 为 `356921713d03260b566b1160ee38c6b51c9f2654210e0a89e3840f39599febd3`。文件中 success 为 1。解包 numpy 的 _object 后读取 bus 与 branch，使用标幺制，baseKV 列不参与运算。

提取时已逐行核对两套数据的 bus 1–6 列与 branch 1–5、9 列。参考值保留原始浮点精度，不通过本仓库求解器生成。标准解单独存放在 tests/ref9.json、tests/ref14.json，网页不加载测试文件。输出列如下。

| 数组 | 来源列 | 顺序与单位 |
| --- | --- | --- |
| bus | 1、8、9 | id，Vm（pu），Va（°） |
| branch | 1、2、14–17 | f，t，Pf（MW），Qf（Mvar），Pt（MW），Qt（Mvar） |

如要外部复核，下载上面两份标准解到同一目录，在该目录用 Python 与 SciPy 读取。此步骤独立于前端及 Node 测试。

```python
import json
from scipy.io import loadmat

m = loadmat("soln9_pf_vg.mat")
b9, e9 = m["bus_soln"], m["branch_soln"]
b9[b9[:, 0] == 30, 0] = 3
for col in (0, 1):
    e9[e9[:, col] == 30, col] = 3
print(b9[:, [0, 7, 8]], e9[:, [0, 1, 13, 14, 15, 16]])
with open("case14.json", encoding="utf-8") as f:
    d = json.load(f, object_hook=lambda x: x.get("_object", x))
assert d["success"] == 1
print([[b[0], *b[7:9]] for b in d["bus"]])
print([e[:2] + e[13:17] for e in d["branch"]])
```

## 独立加压与断线实验

tests/limited14.json 是额外跑出的 130% 工况电压，单列于 162 项基准测试之外。使用 pandapower 3.3.0，按节点顺序保存两列数值。以下复现代码只用于外部交叉验证。

```python
import pandapower as pp
import pandapower.networks as nw

net = nw.case14()
net.load[["p_mw", "q_mvar"]] *= 1.3
pp.runpp(net, algorithm="nr", trafo_model="pi", enforce_q_lims=True,
         tolerance_mva=1e-10, numba=False)
print(net.res_bus[["vm_pu", "va_degree"]].values.tolist())
print(net.res_gen.q_mvar.tolist())

for limit in (True, False):
    net = nw.case14()
    net.line.at[0, "in_service"] = False
    try:
        pp.runpp(net, algorithm="nr", trafo_model="pi", enforce_q_lims=limit,
                 max_iteration=40, numba=False)
        print(net.res_gen.q_mvar.tolist())
    except pp.LoadflowNotConverged:
        print("未收敛")
```

原负荷切除 1–2 支路，启用限值时 pandapower 未收敛，关闭后节点 2 的无功为 83.72992568 Mvar，超过其 50 Mvar 上限。该实验仅记录特定算法和初始化下的结果。

## 使用说明

本仓库的原创代码使用 MIT。上游数据和公开参考数值保留各自来源，详见 [MATPOWER 许可及算例说明](https://github.com/MATPOWER/matpower/blob/8.1/LICENSE) 和 [pandapower 项目](https://github.com/e2nIEE/pandapower)。求解器与绘图逻辑均用 JavaScript 自行实现。
