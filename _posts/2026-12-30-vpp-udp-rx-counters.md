---
layout: post
title: "一次 VPP UDP 小包测试，应该先看哪些计数器？"
date: 2026-12-30 00:00:00 -0800
tags:
  - VPP
  - DPDK
  - 性能排查
---

做 UDP 小包转发测试时，我通常先回答三个问题：**包在哪一段少了？收包压力分散到了哪些 worker？哪个处理节点最值得继续看？**

这三个问题有先后顺序。假如包已经丢在 NIC 的接收路径，VPP 节点的处理速率只能反映成功收进来的流量。假如流量只打到少数 RX 队列，整个进程的平均 CPU 指标也很难解释为什么吞吐到不了预期。

下面以一条简单的单向转发路径为例。测试仪从一个端口发 UDP，VPP 从一个接口收包，经转发后从另一个接口发出，测试仪在对端收包。

## 1. 同一轮测试，记录四个位置的包数

| 位置 | 记录什么 | 从哪里取 |
|---|---|---|
| 测试仪发送端 | 实际发出的测试包数 | 测试仪 TX 统计 |
| VPP 入接口 | 收到的包数 | `show interface` |
| VPP 出接口 | 发出的包数 | `show interface` |
| 测试仪接收端 | 实际收到的测试包数 | 测试仪 RX 统计 |

每轮固定包长、流数和发送速率。测试开始前取一次计数，停止发包并等待在途包收完后再取一次，用两次之差比较。只测单向流时，也要确认接口没有混入其他流量。

<figure class="technical-figure">
  <figcaption>单向转发的四个计数点 · 示例数据</figcaption>
  <ol class="packet-steps" aria-label="按包转发顺序排列的四个计数点">
    <li><span>测试仪发送</span><strong>100,000,000</strong></li>
    <li><span>VPP 入接口 RX</span><strong>96,000,000</strong></li>
    <li><span>VPP 出接口 TX</span><strong>95,999,950</strong></li>
    <li><span>测试仪接收</span><strong>95,999,950</strong></li>
  </ol>
  <p class="figure-note"><strong>先查入口：</strong>前两个计数点相差 400 万包，VPP 入接口与出接口之间只差 50 包。</p>
</figure>

这个例子先看 RX 硬件和驱动计数器。如果入接口 RX 与出接口 TX 之间的差值才是主要部分，就先看 VPP 的错误计数和转发路径。

## 2. RX 少包，先分清队列接收压力和 mbuf 分配压力

<figure class="technical-figure">
  <figcaption>入口少包以后，下一步查什么？</figcaption>
  <dl class="diagnostic-branches">
    <div><dt><code>imissed</code> 增长</dt><dd>看 RX 队列的实际收包分布、worker 轮询和描述符配置。</dd></div>
    <div><dt><code>rx_nombuf</code> 增长</dt><dd>看 buffer pool 余量、NUMA 归属和 buffer 回收。</dd></div>
  </dl>
  <p class="figure-note">两者都采集同一时间窗口的增量，并核对 PMD 是否支持这些计数。</p>
</figure>

DPDK 有两个容易混在一起看的字段：

| 指标 | 含义 | 增长时优先检查 |
|---|---|---|
| `imissed` | 硬件因接收侧没有可用缓冲而丢失的包 | RX 队列负载、worker 是否及时轮询、队列描述符配置 |
| `rx_nombuf` | RX 路径中 mbuf 分配失败的次数 | buffer pool 可用量、所属 NUMA 节点、buffer 是否及时回收 |

看同一轮测试里的增量，并核对使用的 PMD 如何映射硬件统计。有些驱动或工具会显示 `rx_missed_errors` 一类的扩展计数。DPDK 也明确说明，有些 NIC 所不支持的统计字段会返回零，所以单个零值不足以排除该类问题。[DPDK rte_eth_stats 文档](https://doc.dpdk.org/api/structrte__eth__stats.html)

## 3. 查 RSS 时，把队列配置和实际负载放在一起看

```bash
vppctl show interface rx-placement
vppctl show runtime
```

`show interface rx-placement` 能告诉你每条 RX 队列由哪个 worker 轮询。结合可用的每队列统计，以及 `show runtime` 里各 worker 的 `dpdk-input` 和下游节点数据，可以看压力实际落在哪里。若多个接口由同一个 worker 处理，节点统计可能混合这些接口的流量，这时每队列计数更有价值。[VPP 26.02 接口 CLI 文档](https://docs.fd.io/vpp/26.02/cli-reference/clis/clicmd_src_vnet.html)

我会固定包长和总发送速率，先测一个固定五元组，再增加能参与 RSS 哈希的字段变化。比如已经确认 NIC 对 UDP 源端口做哈希，就只增加源端口的取值数量。每轮对比队列包数、吞吐和 RX 丢包增量。

如果固定五元组时只有少数队列忙，而增加流数后更多队列开始工作、丢包同时下降，这就有了进一步验证 RSS 分布的依据。**配置了多少条 RX 队列，和这轮测试实际用到了多少条，是两个不同的数据。**

## 4. 包已经进了 VPP，再看错误和节点开销

```bash
vppctl show errors
vppctl show runtime
```

先看 `show errors` 在本轮里增加了哪些计数，再沿着实际启用的节点找对应路径。看 `show runtime` 时，我会把处理量、调用次数和节点开销一起看。单个节点的 vector 计数用于理解该节点处理了多少工作，尤其在存在分支、handoff 或复制的路径上，不能把任意两个节点的 vector 计数直接相减当作丢包。

定位到某个节点后，再按 worker 用 `perf` 取样。如果要判断一次查表优化值不值得做，先测这个节点占 worker CPU 周期的比例，再保持包长、流数、速率和队列映射一致做 A/B 对比。这样，吞吐变化才有机会归因到这次优化。

一轮测试做完，我希望能写下一句具体的结论，例如：**“丢包主要出现在入口。增加参与 RSS 哈希的 UDP 源端口数量后，活跃队列变多，RX missed 增量下降。”** 这句话同时交代了丢包位置、实验变量和直接证据，也给下一轮实验留下了明确的起点。
