# Phaser Starter · 摘星星演示

Phaser 4.2.1（MIT，免费开源）最小可玩演示：方向键 / WASD 移动，吃星星加分，撞陨石或超时结算，可再来一把。证明“Phaser 链路在这台机器上能跑通”。

## 项目结构

```
phaser-starter/
├── index.html          # 入口，加载 vendor/phaser.min.js + src/main.js
├── src/main.js         # 游戏全部代码（原创，程序化绘图，无外部素材）
├── vendor/phaser.min.js# Phaser 4.2.1（npm 装的，随项目走，部署不用再装）
├── DESIGN.md           # 玩法设计文档
├── README.md           # 本文件
├── package.json        # npm 清单（phaser 依赖）
├── verify.py           # Playwright 验收脚本
└── screenshots/        # 验收截图（本地用，不随游戏上传）
```

## 环境

- Node v24.22.1，npm 10.9.4；Phaser 4.2.1（`npm install phaser`，2026-12-02 实测一次装上）。
- 出站走代理：npm 已配 `proxy` / `https-proxy`（走环境变量里的出口代理）；`node_modules` 不提交，只提交 `vendor/phaser.min.js` 即可部署。
- 浏览器：Python Playwright + 无头 Chromium。

## 怎么跑

```bash
cd phaser-starter
python3 -m http.server 8931        # 任意静态服务器即可
# 打开 http://127.0.0.1:8931/
```

直接双击 `index.html` 也能打开（file:// 下 Phaser 可跑），但推荐走 HTTP，与线上一致。

## 怎么验证

```bash
python3 verify.py
```

验收脚本做这些事：开无头 Chromium、收集全部控制台报错、标题屏截图、点开始、按方向键确认玩家移动、自动寻星确认分数上涨、短局（`?time=12`）等到超时结算并截图、点“再来一把”确认重开分数清零、瞬移到陨石位置确认撞陨石结算。结束打印 `VERDICT: PASS/FAIL` 与控制台报错数。

## 素材规则

- 本演示全部程序化绘制，**无外部素材、无联网**。
- 以后要美术素材：只用 CC0 免费包当参考（见 `../assets-reference/`），**比赛提交的游戏素材必须自己重画，不能直接拷进去**。
- 不要用来源不明、协议不明的图；不要把代理 URL、密钥、Token 写进任何文件。

## 验收记录（2026-12-02）

- `python3 verify.py`：**VERDICT: PASS，0 控制台报错**（标题屏 / 移动 / 吃星星涨分 / 超时结算 / 再来一把 / 撞陨石结算全过）。
- 修掉的 bug：
  1. Phaser 4 砍掉了 `this.input.keyboard.createCursorObjects()`（报 `is not a function`），改成 `addKeys('UP,DOWN,LEFT,RIGHT')`，取键名改为大写 `LEFT/RIGHT/UP/DOWN`。
  2. 本机 playwright 包要 1255 版浏览器，缓存里只有 1248 版 headless shell：`verify.py` 用 `executable_path` 直接指到 1248 的 binary，不重新下载。
- 截图在 `screenshots/`（本地用，不上传）。
