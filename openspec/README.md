# OpenSpec 变更管理目录

本目录用于管理项目的所有变更，遵循 `docs/dev_standards/` 中的 AI-SDD 工作流。

## 目录结构

```
openspec/
├── changes/             # 进行中的变更
│   └── <动作>-<对象>-<描述>/
│       ├── proposal.md
│       ├── specs/
│       ├── design.md
│       └── tasks.md
└── archive/             # 已完成的变更（按 YYYY-MM-DD-<功能名>/ 归档）
```

## 变更命名约定

`<动作>-<对象>-<描述>`，动作 ∈ {`add`, `fix`, `refactor`, `update`, `remove`}。

例如：
- `add-trtc-realtime-api`
- `fix-top10-share-rounding`
- `refactor-anomaly-detector`

## 工作流

完整流程：提案 → 规格 → 设计 → 任务 → 实现 → 验证 → 归档（见 L0 总纲 §4）。
小改动可走快速路径：仅 `proposal.md`（含简要任务清单）。

完成后：
1. 文件夹整体移到 `archive/YYYY-MM-DD-<功能名>/`
2. 更新根目录 `CHANGELOG.md`
