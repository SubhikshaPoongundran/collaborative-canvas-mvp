# Collaborative Canvas — Real-Time Drawing (MVP+)
Multi-user drawing on HTML5 Canvas with WebSockets. Includes brush, eraser, colors, width, presence, live cursors, and **global undo/redo**.

## ✨ Features
- Brush & Eraser (eraser uses `destination-out`)
- Color picker & stroke width
- Real-time sync (micro-batched stroke segments)
- Online users list with colors
- Remote cursor indicators
- **Global Undo/Redo** (last visible stroke toggled for all)

---

## 🚀 Setup

```bash
# 1) Clone or put files in a folder
# 2) Install deps
npm install

# 3) Run
npm start
