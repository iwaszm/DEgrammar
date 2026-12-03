# Deutsche Grammatik

一个无需后端的德语语法速查站。页面通过 URL hash 定位章节，例如 `#pronomen`、`#artikel`、`#plural-regeln`、`#substantiv-familien`、`#v2n`、`#a2n` 和 `#verb-combo`。旧链接 `#basis` 和 `#nomen-bildung` 会跳转到对应的新页面。

## 本地开发

使用静态 Web 服务器提供仓库根目录，再打开 `index.html`。页面使用浏览器 ES Modules，因此不要直接用 `file://` 打开。

```sh
npm install
npm run build:css
npm test
```

## 文件分工

| 路径 | 职责 |
| --- | --- |
| `index.html` | 页面结构、静态语法说明、空表格容器 |
| `assets/js/app.js` | 初始化入口 |
| `assets/js/navigation.js` | URL hash、页面切换、菜单状态 |
| `assets/js/features/` | 各语法栏目筛选与渲染 |
| `assets/js/utils/` | HTML 安全输出与表格空状态 |
| `assets/data/` | 语法条目与词族释义 |
| `assets/css/` | 自定义样式及生成的 Tailwind CSS |

修改动态表格内容时，请编辑 `assets/data/` 中对应的数据文件。表格行由功能模块生成，不在 `index.html` 中重复维护。若新增 Tailwind 类名，运行 `npm run build:css` 并提交生成的 CSS。

## Reike 德语知识库

在仓库根目录运行以下命令。第一条读取本地 SRT 并生成德语全文及来源目录，第二条调用本机 Ollama 的 `gemma4:e4b` 生成纯德语知识卡初稿。

```powershell
$reikePython = 'C:\Users\iwasz\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
& $reikePython -X utf8 scripts/reike.py import
& $reikePython -X utf8 scripts/reike.py extract
```

从 `knowledge/reike/README.md` 进入五个分类。各分类列出全文、视频链接和当前知识卡。`sources.json` 记录视频 ID、字幕相对路径、播放列表、清理后正文哈希及导入问题。原始 SRT 仍从 `D:\e\codex\X\video\Reike` 读取。生成目录由 Git 忽略。

新增字幕后重新运行这两条命令。导入按视频 ID 合并相同正文，发现冲突时保留上次成功导入的版本。移走已有视频的字幕时，旧记录保留并列入 `missing_ids`。`import --source <目录> --output <目录>` 可独立构建另一套语料，后续命令使用相同的 `--output`。导入只需要 Python 标准库。

提炼逐个视频保存进度。用 `extract --limit 10` 分批运行，或用 `extract --video <视频ID>` 定向处理。重复执行时会跳过已有卡片文件，其他失败的视频可重试。模型输出无法在全文中找到例句时，脚本将未生成卡片的视频写入 `extraction-errors.json`。

如果标题明确写着 `10 Bedeutungen` 之类的数量，新提炼会要求逐个覆盖，并在有原字幕依据的卡片数不符时报告问题。

### 复核和合并知识卡

在 `card-data/<视频ID>.json` 修订卡片。对照全文核实规则、例句和来源后，将 `status` 设为 `reviewed`。跨视频合并同一知识点时，在保留的卡片中合并 `sources` 和相应的 `examples`，再从原文件移除重复卡片。不同义项各保留一张卡。保留现有卡片的 `id` 以维持链接，并给手工新增卡片分配该文件内唯一的 ID。

字幕正文变化时，相关卡片会回到 `needs_review`。重新核实后，将对应 `sources` 项的哈希更新为 `sources.json` 中的当前值，再标为 `reviewed`。运行 `extract --render-only` 刷新 Markdown 卡片和分类索引。手动修改保存在 `card-data`，该目录可随本地知识库一同备份。

### 更新网页 Wortschatz

`#wortschatz` 按核心词索引五个 Reike 分类的词条。单击词条可展开德语释义、例句和视频来源。词条按词类筛选，待复核义项带有 `Zu prüfen` 标记。

新增或修改学习卡片后，用本机 Ollama 生成待选词条，再核对并补入 `scripts/reike-headwords.json`。提议文件在本地知识库的 `wortschatz-proposals.json`，已有人工映射继续保留。

```powershell
& $reikePython -X utf8 scripts/reike_headword_proposals.py
& $reikePython -X utf8 scripts/reike.py export-wortschatz
```

映射以 `视频ID:卡片ID` 为键。每张卡的 `entries` 可以有多条，分别填写网页显示的 `word`、字母索引使用的 `core`、词类 `kind`。拆分义项时，可填写独立的 `definition`、`examples`（每条含 `text` 和 `video_id`）和来源视频 ID 列表 `sources`。确认同一词条的两个释义相同后，可给它们填写相同的 `merge` 值，导出时保留合并后的例句和来源。

网页静态数据为 `assets/data/reike-wortschatz.json`。导出会检查覆盖率和例句。发现新卡片缺少映射时，命令列出相应 ID，网页继续使用上一次完整数据。卡片内容变化时，保留已有映射并将受影响的网页义项标为待复核。

### 家族词、近义词和语义搜索

词条有独立的链接，例如 `#wortschatz/verb/abarbeiten`。家族词和已核对的近义词可直接打开对应词条。浏览器后退可回到前一个词条或原来的搜索列表。

打开本机 Ollama 后，执行以下命令更新索引并预览网页。索引使用 `embeddinggemma-2:740m`，上次的义项向量会重复使用。浏览器打开 `http://127.0.0.1:8000/#wortschatz`。可用 `--port` 指定其他端口。

```powershell
& $reikePython -X utf8 scripts/wortschatz_index.py
& $reikePython -X utf8 scripts/wortschatz_server.py
```

Wortschatz 先显示字形结果，再合并本地语义结果。关闭 Ollama 或用普通静态站点访问时，字形搜索和已经生成的关联链接仍可使用。

在 `scripts/wortschatz-relations.json` 维护家族词和已核对的近义词。家族成员使用词条路径去掉 `#wortschatz/` 后的 ID。用 `scripts/wortschatz_index.py --candidates abarbeiten` 查看该词的模型候选和义项 ID。确认一对义项可以近义使用后，将两个义项 ID 加入 `synonyms`。义项的释义或例句改动后，旧 ID 会被报告为待重新复核。仅更新关联链接时，执行 `scripts/wortschatz_index.py --relations-only`，这一操作无需 Ollama。每次导出新词汇数据后，至少要重导出关联链接，才能让网页使用与当前词汇数据匹配的版本。
