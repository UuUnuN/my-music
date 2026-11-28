# My Music · 个人在线音乐网站

一个用 **GitHub 仓库当存储、GitHub Pages 当服务器** 的个人音乐网站。
访客打开网页即可浏览、搜索、播放音乐；网站所有者可以在上传页选择电脑里的音乐文件，直接提交到自己的 GitHub 仓库，歌曲列表自动更新。

- 前端：HTML5 + CSS3 + 原生 JavaScript + HTML5 Audio API
- 部署：GitHub Pages（免费）
- 存储：GitHub 仓库中的 `music/`（音频）、`covers/`（封面）、`data/songs.json`（歌曲数据）
- 上传：浏览器直接调用 GitHub REST API（Contents API）
- 不使用 Cloudflare、R2、Workers，不需要服务器和数据库

> 当前音乐库中只有一首已上传的歌曲（`废废已废废`）。如需清空或继续添加，参考[清空音乐库](#清空音乐库)与上传章节。

---

## 目录

1. [功能特性](#一功能特性)
2. [技术架构](#二技术架构)
3. [目录结构](#三目录结构)
4. [本地预览](#四本地预览)
5. [部署到 GitHub Pages](#五部署到-github-pages)
6. [创建 Fine-grained Token](#六创建-github-fine-grained-token)
7. [配置上传功能](#七配置上传功能)
8. [安全说明（必读）](#八安全说明必读)
9. [上传流程与实现细节](#九上传流程与实现细节)
10. [GitHub 限制与建议](#十github-限制与建议)
11. [歌曲数据格式](#十一歌曲数据格式)
12. [本地数据（LocalStorage）](#十二本地数据localstorage)
13. [常见问题](#十三常见问题)
14. [浏览器兼容性](#十四浏览器兼容性)
15. [部署检查清单](#十五部署检查清单)
16. [清空音乐库](#清空音乐库)
17. [版权提醒](#版权提醒)

---

## 一、功能特性

**界面**

- 瑞士国际主义风格（Swiss Style）：纸白底、墨黑字、瑞士红点缀、1px 网格线、无圆角、无渐变
- 首页：欢迎区、最近添加、最近播放、推荐专辑、音乐分类、全局搜索框
- 侧边导航：首页、全部歌曲、专辑、艺术家、我的收藏、我的播放列表、最近播放、上传音乐
- 响应式：电脑 / 平板 / 手机；手机端使用底部导航与简化播放器
- 封面懒加载、骨架屏、空状态提示、Toast 通知、键盘可访问

**播放器（固定底部）**

- 播放 / 暂停、上一首 / 下一首、拖动进度、当前时间与总时长
- 音量调节、静音
- 顺序播放、随机播放、单曲循环、列表循环
- 播放队列面板、收藏当前歌曲、自动播放下一首
- LocalStorage 记住音量、静音、播放模式、上次播放的歌曲与进度
- 支持系统媒体控制（Media Session，锁屏/耳机按键）

**音乐库**

- 搜索歌曲名 / 歌手 / 专辑 / 流派
- 按最近添加、最早添加、歌曲名、歌手、专辑、时长排序
- 分页（长列表）、歌曲列表播放 / 收藏 / 更多操作
- 专辑、艺术家自动聚合
- 收藏、播放列表（新建 / 重命名 / 删除 / 排序 / 移除 / 添加歌曲）、最近播放
- 所有个人数据保存在浏览器 LocalStorage，无需注册登录

**上传**

- 拖拽或点击选择，支持多首、支持音频与封面
- 自动读取元数据：标题、歌手、专辑、流派、内嵌封面、时长
- 支持 MP3（ID3v2 / ID3v1）、FLAC（Vorbis Comment / Picture）、OGG（Vorbis / Opus）、M4A（MP4 atoms）、WAV（LIST INFO）
- 读取失败时可手动填写
- 上传进度、结果提示、失败重试
- 自动生成唯一安全文件名，避免覆盖
- 自动更新 `data/songs.json` 并提交 Commit
- 使用文件 sha 做乐观锁 + 冲突重试，避免并发覆盖他人的修改
- 处理 GitHub API 限流、权限错误、网络错误、文件过大
- 上传成功后前台歌曲列表立即更新

---

## 二、技术架构

```
浏览器
├── 访客：读取 data/songs.json → 渲染列表 → HTML5 Audio 播放 music/ 下的音频
│        （封面来自 covers/，音频按需加载）
└── 站长：上传页 → GitHub REST API → PUT 音频/封面 → 读取并更新 songs.json
                                   ↓
                            GitHub 仓库（Commit）
                                   ↓
                    GitHub Pages（自动构建，1–2 分钟生效）
```

- 歌曲列表 `data/songs.json` 通过 `fetch` 读取，并在 LocalStorage 缓存 10 分钟，再次打开先渲染缓存再后台刷新。
- 播放使用 `new Audio()`，仅在用户点击时设置 `src`，避免一次性加载全部音频。
- 上传使用 `fetch`（读取文件信息）与 `XMLHttpRequest`（上传进度），只依赖浏览器原生 API。
- 音频文件以二进制形式存入仓库；上传时使用的 Base64 仅是 GitHub Contents API 的**传输编码**，不会以 Base64 存进仓库。

---

## 三、目录结构

```
music-website/
├── index.html              # 单页应用入口
├── favicon.svg             # 站点图标
├── .nojekyll               # 让 GitHub Pages 跳过 Jekyll 处理
├── css/
│   ├── style.css           # 基础样式、布局、卡片、列表、上传页、响应式
│   └── player.css          # 底部播放器、进度条、播放队列
├── js/
│   ├── util.js             # 工具函数、封面占位图、Toast、弹窗
│   ├── library.js          # LocalStorage：收藏 / 歌单 / 最近播放 / 设置 / 上传配置
│   ├── metadata.js         # 原生解析音频标签与内嵌封面、读取时长
│   ├── github.js           # GitHub Contents API 客户端（并发安全、限流处理）
│   ├── player.js           # 播放器核心
│   ├── upload.js           # 上传页与上传流程
│   └── app.js              # 路由、视图渲染、搜索、收藏、歌单、设置
├── data/
│   └── songs.json          # 歌曲数据（网站读取的唯一数据源）
├── music/                  # 音频文件（当前含 1 首歌曲）
├── covers/                 # 封面图片（当前为空，封面可选）
└── README.md
```

> `index.html` 必须位于仓库根目录（或 Pages 配置的发布目录根），否则会 404。

---

## 四、本地预览

在 `music-website` 目录下启动一个静态服务器（**不要**直接双击用 `file://` 打开，浏览器会阻止读取 `data/songs.json`）。

推荐使用支持 HTTP Range 的服务器，进度条拖动才正常（需要安装 Node.js，`npx` 会在首次运行时自动下载 `serve`）：

```bash
cd music-website
npx serve .
# 打开 http://localhost:3000
```

也可以使用 Python（简单，但 `http.server` 不支持 Range，拖动进度可能无效，页面会给出提示；播放与上传不受影响）：

```bash
cd music-website
python -m http.server 8000
# 打开 http://localhost:8000
```

VS Code 的 Live Server 等工具也可以。

---

## 五、部署到 GitHub Pages

### 1. 创建仓库

登录 GitHub → 右上角 `+` → **New repository**：

- Repository name：例如 `my-music`
- 可见性：**Public**（私有仓库使用 Pages 需要付费计划）
- 不要勾选 “Add a README file”（避免与本地文件冲突）

### 2. 上传网站代码

**方式 A：网页上传（适合新手）**

1. 进入仓库 → **Add file** → **Upload files**
2. 把 `music-website` **里面的所有内容**（`index.html`、`css/`、`js/`、`data/`、`music/`、`covers/` 等）拖进去
3. 注意：仓库根目录必须直接看到 `index.html`，不要多套一层 `music-website/` 文件夹
4. 填写提交信息 → **Commit changes**

> GitHub 网页上传单次最多 100 个文件。歌曲很多时建议用 Git 命令。

**方式 B：Git 命令**

```bash
cd music-website
git init
git add .
git commit -m "init: My Music"
git branch -M main
git remote add origin https://github.com/你的用户名/my-music.git
git push -u origin main
```

### 3. 确认目录

仓库根目录应包含：

- `index.html`
- `css/`、`js/`
- `data/songs.json`
- `music/`（音频）
- `covers/`（封面）

如果 `music/` 或 `covers/` 是空目录，Git 不会保留空目录。可以在里面放一个 `.gitkeep`（本项目已内置）。

### 4. 开启 GitHub Pages

仓库 → **Settings** → 左侧 **Pages**：

- **Source**：Deploy from a branch
- **Branch**：`main`，目录选 `/(root)`
- 点击 **Save**

### 5. 获取访问地址

等待 1–2 分钟，页面顶部会显示：

```
https://你的用户名.github.io/my-music/
```

打开即可访问。若仓库名是 `你的用户名.github.io`，地址就是 `https://你的用户名.github.io/`。

### 6. 修改网站名称

打开网站 → 左下角「设置」→ 修改「网站名称」→ 保存。
名称保存在当前浏览器；如果想对所有访客生效，请修改 `index.html` 中的站点标题与品牌文字，并把 `js/library.js` 里 `siteName()` 的默认值 `'My Music'` 改成你的名称。

### 7. 之后的更新

每次上传音乐，上传工具会自动提交 Commit；修改代码后推送即可：

```bash
git add .
git commit -m "update"
git push
```

**注意**：上传音乐会在仓库里创建新文件，你本地的 Git 仓库可能会落后。下次 `git push` 前先 `git pull --rebase`，避免冲突。

---

## 六、创建 GitHub Fine-grained Token

> 公开网站不能安全地内置写权限，所以上传需要一枚只对音乐仓库有 Contents 读写权限的 Token。

1. 登录 GitHub → 右上角头像 → **Settings**
2. 左侧最下方 → **Developer settings**
3. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
4. 填写：
   - **Token name**：`my-music-upload`
   - **Expiration**：30 天或 90 天（到期后重新生成）
   - **Resource owner**：你的账号
   - **Repository access**：`Only select repositories` → 只勾选你的音乐仓库（例如 `my-music`）
5. **Permissions** → **Repository permissions**：
   - **Contents**：`Read and write`（必需）
   - **Metadata**：`Read-only`（GitHub 会自动勾选）
   - 其他权限全部保持 `No access`
6. 点击 **Generate token**，复制形如 `github_pat_xxxxxxxx` 的字符串

> Token 只显示一次。不要把它写进代码、README、聊天记录或截图里。

**不要使用** Classic Token（权限过大）。**不要**给 Token 授予 `repo` 以外的无关权限。

---

## 七、配置上传功能

### 方式 A（推荐）：在本地运行网站后上传

1. 本地启动站点（`npx serve .`）
2. 打开 `http://localhost:3000/#/upload`
3. 在右侧「GitHub 上传配置」中填写：
   - 仓库所有者：你的 GitHub 用户名
   - 仓库名称：例如 `my-music`
   - 分支：`main`
   - Token：粘贴 `github_pat_...`
4. 勾选/取消「在此浏览器记住配置」：
   - 勾选 → 保存到 LocalStorage，下次打开仍在
   - 取消 → 只保存到 sessionStorage，关闭标签页即失效
5. 点击「保存配置」→「测试连接」，看到 `已连接 … 已有 N 首歌` 即成功
6. 添加音乐 → 点击「开始上传」
7. 上传完成后建议点击「清除凭证」，把 Token 从浏览器中删除

本地管理的逻辑：上传是站长自己的操作，公开站点只负责展示，访客拿不到你电脑上的 Token。

### 方式 B：直接在线上 Pages 页面上传（谨慎）

在公开的 Pages 地址上配置 Token 也能工作，但风险更高：

- Token 会保存在**你正在使用的这个浏览器**里；
- 同一台电脑上的其他人、或任何能在该页面执行脚本的漏洞，都可能读到它；
- 因此**不要在公共电脑、共享浏览器、录屏演示时配置 Token**；
- 上传完请立即「清除凭证」，或使用「仅本次会话」。

### 测试上传

1. 选择一首本地音乐（建议先压缩到 25MB 以内）
2. 确认自动读取的歌名 / 歌手 / 专辑，可手动修改
3. 点击封面可更换图片（JPG / PNG / WebP）
4. 开始上传，观察进度
5. 成功后回到仓库，应能看到：
   - `music/` 下新的音频文件
   - `covers/` 下新的封面（如有）
   - `data/songs.json` 新增一条记录
   - 一次新的 Commit
6. 回到网站刷新，新歌应出现在首页「最近添加」与「全部歌曲」中

---

## 八、安全说明（必读）

GitHub Pages 是**纯静态公开网站**，没有后端，也没有真正的权限校验。请理解以下事实：

1. **不要把 Token 硬编码在 HTML / JS / JSON 里。** 一旦写进代码并推送到公开仓库，等于把仓库写权限公开了。本项目只在浏览器运行时保存 Token，源码中不含任何凭证。
2. **Token 只保存在浏览器本地**（LocalStorage 或 SessionStorage），不会写入仓库文件，也不会随页面发送给访客。
3. **上传入口不是安全的管理员后台。** 它只是给站长自己用的工具。任何人打开你的站点，如果没有 Token，也无法上传。
4. **公开站点无法保证「只有站长能上传」**：如果你把 Token 留在一台别人也能使用的浏览器里，别人就能用它上传。请在上传完成后清除凭证。
5. **最小权限**：只授权指定仓库、只给 `Contents: Read and write`、设置过期时间。
6. **定期轮换**：Token 过期或疑似泄露时，立即到 GitHub 撤销并重新生成。
7. **不要在录屏 / 截图 / 直播中展示 Token。**
8. 「仅本次会话」选项会把配置放在 SessionStorage，关闭标签页后自动消失。
9. 如果 Token 泄露：GitHub → Settings → Developer settings → 对应 Token → **Delete/Revoke**，然后重新生成。
10. 修改网站代码时，不要引入来源不明的第三方脚本，避免 XSS 读取 LocalStorage。

> 想彻底避免浏览器保存写权限，可以进一步把上传做成「GitHub 仓库内的工作流」或只在本地运行的管理页面。本项目已把上传页与前台展示解耦，本地使用完全够用。

---

## 九、上传流程与实现细节

```
选择文件
  → 格式 / 大小校验（>100MB 直接阻止）
  → 读取标签与时长（失败允许手填）
  → 提取内嵌封面或手动选择封面
  → 生成唯一文件名：日期-时间-随机串-标题slug
  → PUT music/<文件名>            （显示上传进度）
  → PUT covers/<文件名>           （如有封面）
  → GET data/songs.json           （拿到最新内容与 sha）
  → 合并新歌 → PUT data/songs.json（带 sha，冲突自动重读重试）
  → Commit 完成 → Pages 构建 → 前台刷新
```

要点：

- **并发安全**：更新 `songs.json` 时携带文件的 `sha`，如果期间有人提交过，GitHub 返回 409/422，程序会自动重新读取最新文件、重新合并、最多重试 4 次。
- **唯一文件名**：`20261127-153012-a1b2-night-flight.mp3`，避免同名覆盖，也方便在仓库中查看。
- **重试不重复**：同一次上传内复用已生成的路径与 sha，失败重试不会产生重复文件（已成功上传的音频会跳过）。
- **限流**：认证用户每小时约 5000 次 API 调用；触发限流时会提示重试时间。
- **单文件上限**：GitHub Contents API 单文件 100MB，超过会被拒绝；建议 25MB 以内。
- **封面**：可读取 ID3/FLAC/M4A 内嵌封面，自动上传到 `covers/`；也可点击歌曲卡片手动选择封面。
- **上传后前台更新**：上传成功会立即写入当前页面内存，切到「全部歌曲」即可看到；其他设备刷新后生效。
- **Pages 构建延迟**：Commit 后 Pages 通常 1–2 分钟更新，音频本身是独立静态文件，一般刷新即可访问。

---

## 十、GitHub 限制与建议

| 项目 | 限制 | 说明 |
| --- | --- | --- |
| 单个文件 | 100MB（硬限制） | 上传前会检查，超过直接阻止 |
| 推荐单曲大小 | ≤ 25MB | 移动端加载更快，减少流量 |
| Pages 站点总大小 | 约 1GB | 仓库中用于发布的文件累计大小 |
| Pages 月带宽 | 约 100GB（软限制） | 访问量大时可能被限速 |
| 仓库体积 | 持续增长 | 每次上传都会增加历史，Git 仓库会越来越大 |
| Contents API | 单文件 100MB | Base64 传输会使请求体变大 |
| API 限流 | 约 5000 次/小时 | 认证用户；失败会提示 |

建议：

- 音乐尽量压缩为 **MP3 128–192kbps** 或 OGG，避免直接放超大的 WAV / 无损 FLAC；
- **不要**用 Git LFS 作为 GitHub Pages 的音频方案（Pages 不会走 LFS，链接会失效）；
- **不要**把音频转成 Base64 存进仓库（体积膨胀 33%，且无法直接流式播放）；
- 定期清理不再听的歌曲（删除 `music/` 文件 + 从 `songs.json` 移除记录）；
- 仓库接近 1GB 时考虑换仓库或降低音质；
- 本方案适合个人小规模音乐库，不适合当公开音乐平台或网盘使用。

---

## 十一、歌曲数据格式

`data/songs.json` 支持两种格式：

**推荐（对象格式，上传工具会自动维护）**

```json
{
  "version": 1,
  "updatedAt": "2026-11-27T01:20:00.000Z",
  "songs": [
    {
      "id": "s_9f3a2c_ab12",
      "title": "夜航",
      "artist": "星尘电台",
      "album": "深夜频率",
      "genre": "电子",
      "duration": 210,
      "src": "music/20261127-153012-a1b2-night-flight.mp3",
      "cover": "covers/20261127-153012-a1b2-night-flight.png",
      "addedAt": "2026-11-27T01:20:00.000Z",
      "size": 4123456
    }
  ]
}
```

**兼容（纯数组格式）**

```json
[
  { "id": "s_1", "title": "歌曲", "artist": "歌手", "src": "music/song.mp3" }
]
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 唯一 ID，收藏 / 歌单用它关联歌曲 |
| `title` | 是 | 歌曲名 |
| `artist` | 建议 | 歌手，缺省显示“未知艺术家” |
| `album` | 否 | 专辑，缺省显示“未知专辑” |
| `genre` | 否 | 流派，用于首页分类 |
| `duration` | 建议 | 秒数，用于列表显示 |
| `src` | 是 | 相对仓库根目录的音频路径 |
| `cover` | 否 | 相对路径封面；没有则自动生成占位封面（纸白网格 + 首字母） |
| `addedAt` | 建议 | ISO 时间，用于“最近添加”排序 |
| `size` | 否 | 字节数，仅作记录 |

路径使用相对路径（`music/xxx.mp3`），这样部署在 `https://用户名.github.io/仓库名/` 下也能正确加载。

---

## 十二、本地数据（LocalStorage）

| Key | 内容 |
| --- | --- |
| `mm.favorites` | 收藏的歌曲 ID 数组 |
| `mm.playlists` | 播放列表（名称、歌曲 ID 顺序、时间） |
| `mm.recent` | 最近播放（最多 60 条） |
| `mm.settings` | 音量、静音、随机、循环模式 |
| `mm.lastPlay` | 上次播放的歌曲与进度 |
| `mm.siteName` | 自定义网站名称 |
| `mm.github` | 上传配置（仓库、分支、Token，可选择仅会话保存） |
| `mm.songsCache` | 歌曲数据缓存（10 分钟） |

- 这些数据只存在浏览器中，不同设备 / 不同浏览器不共享。
- 「设置 → 清除本地数据」会删除收藏、歌单、播放记录、播放设置与歌曲缓存（保留网站名称与上传凭证）。
- 上传凭证可用上传页的「清除凭证」单独删除。

---

## 十三、常见问题

### 1. 打开页面提示无法读取 `data/songs.json`

- 不要用 `file://` 直接打开，请用本地服务器或 Pages；
- 检查 `data/songs.json` 是否存在、JSON 是否合法（可粘贴到 JSON 校验工具）；
- 检查浏览器控制台 Network 面板中该请求的状态码。

### 2. 网站打不开 / 404

- Settings → Pages 中分支与目录是否配置正确（`main` + `/(root)`）；
- 等待 1–2 分钟构建完成；
- 仓库根目录是否直接有 `index.html`；
- 访问地址是否带仓库名：`https://用户名.github.io/仓库名/`。

### 3. 页面能打开但没有歌曲

- `songs.json` 的 `songs` 是否为空数组；
- 音频路径是否正确（区分大小写）；
- 上传后是否等待 Pages 构建完成。

### 4. 点了播放没声音

- 浏览器可能拦截自动播放：再点一次播放按钮；
- 音量 / 静音状态（可用播放器右侧音量条检查）；
- Safari 不支持 OGG，请改用 MP3 / M4A；
- 检查音频文件是否超过 100MB 或被 GitHub 拒绝。

### 5. 拖动进度条无效

- 本地用 `python -m http.server` 时，服务器不支持 HTTP Range，音频无法跳转，页面会提示；
- 换用 `npx serve .`，或直接访问 GitHub Pages（支持 Range）。

### 6. 封面不显示

- 检查 `covers/` 路径与文件名大小写；
- 确认图片格式为 JPG / PNG / WebP；
- 没有封面时会显示自动生成的占位封面（纸白网格 + 首字母），这是正常的。

### 7. 上传报错

| HTTP | 可能原因 | 处理 |
| --- | --- | --- |
| 401 | Token 无效 / 过期 | 重新生成 Token |
| 403（remaining=0） | API 限流 | 等重置时间后再试 |
| 403 | 权限不足 | 确认 Contents 为 Read and write |
| 404 | 仓库 / 分支 / 文件不存在 | 检查 owner、repo、branch 拼写 |
| 409 | 文件冲突 | 程序会自动重试；持续失败可稍后再试 |
| 413 | 文件过大 | 压缩到 25MB 以内 |
| 422 | 参数错误 / sha 不匹配 | 刷新页面后重试 |
| 网络错误 | 无法连接 api.github.com | 检查网络、代理、VPN |

### 8. 上传成功但前台没更新

- GitHub Pages 构建需要 1–2 分钟；
- `songs.json` 请求带时间戳，刷新页面即可拿到最新数据；
- 若仍无：打开仓库确认 Commit 与文件是否存在，或点「设置 → 重新读取歌曲」。

### 9. 如何删除一首歌

1. 在 GitHub 仓库删除 `music/` 下对应音频；
2. 删除 `covers/` 下对应封面（如有）；
3. 编辑 `data/songs.json`，删除该歌曲对象；
4. 提交后等待 Pages 更新。

> 本地浏览器里的收藏 / 歌单会保留失效的 ID，但不会影响播放。

### 10. 手机能上传吗

可以，但大文件在手机上容易因内存/网络失败，建议在电脑上传。iOS Safari 对 FLAC 支持有限，上传后播放建议用 MP3 / M4A。

### 11. Token 泄漏了怎么办

立即到 GitHub → Settings → Developer settings → Personal access tokens 撤销该 Token，重新生成，并在上传页清除旧凭证。

---

## 十四、浏览器兼容性

| 浏览器 | 支持情况 |
| --- | --- |
| Chrome / Edge（近两年版本） | 完整支持 |
| Firefox | 完整支持 |
| Safari 15+（macOS / iOS） | 支持，但不支持 OGG 音频；FLAC 支持较新版本 |
| Android Chrome | 支持 |
| IE | 不支持 |

已使用的现代特性：CSS 变量、Grid/Flex、`aspect-ratio`、`backdrop-filter`、`Media Session`（不支持时自动跳过）、`fetch`、`FileReader`、`TextDecoder`。首次加载需要联网访问 GitHub Pages。

---

## 十五、部署检查清单

- [ ] 仓库为 Public，根目录有 `index.html`
- [ ] `css/`、`js/`、`data/songs.json`、`music/`、`covers/` 均已上传
- [ ] Pages 已开启（main / root），访问地址可打开
- [ ] 首页能显示歌曲，封面正常
- [ ] 点击播放有声音，进度条可拖动（Pages 环境）
- [ ] Token 未出现在任何代码或 JSON 中
- [ ] Fine-grained Token 仅授权该仓库 + Contents 读写
- [ ] 上传一首测试歌曲，仓库出现音频、封面（可选）与 songs.json 变更
- [ ] 刷新网站能看到新歌
- [ ] 上传后清除 Token（如果不再需要）
- [ ] 手机打开检查布局与播放

---

## 清空音乐库

想删除全部歌曲时：

1. 删除 `music/` 下的音频文件（保留 `.gitkeep`）；
2. 删除 `covers/` 下不再使用的封面（保留 `.gitkeep`）；
3. 将 `data/songs.json` 改为：

```json
{
  "version": 1,
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "songs": []
}
```

4. 提交推送，打开网站会显示「音乐库还是空的」，然后通过上传页添加自己的音乐。

如果只想删除某一首，保留其他歌曲：删除对应音频与封面，并从 `songs.json` 的 `songs` 数组中移除该条记录即可。

---

## 版权提醒

- 只上传你**拥有版权或已获授权**的音乐；
- Public 仓库意味着所有人都能直接下载 `music/` 中的文件，请确认这样分享没有问题；
- 不要把付费音乐、他人作品直接公开托管在 GitHub 上；
- GitHub 与版权方可能对侵权内容进行处理，风险由使用者自行承担。

---

**祝使用愉快。如果这个项目帮到了你，欢迎在仓库点一个 ⭐。**
