---
name: tldr
description: Write a TL;DR of the current session. Use when the user runs /tldr.
disable-model-invocation: true
---

# TL;DR

Summarize the whole session, not only the last reply. Use no tools. Output only the TL;DR, in this exact format. Omit a line or section with no content.

```
---
**TL;DR**
TASK: {10 words max}
STATUS: {Completed | Failed | Partial}

1. {LABEL}: {question}? [options]

- {point}
```

Rules:
- LABEL is CONFIRM or PROVIDE. Each question is 10 words max.
- Write 1 to 3 points, 20 words max each. Do not repeat TASK, STATUS, or the questions.
- Do not add dash lines, headings, or extra blank lines.
