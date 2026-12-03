---
name: tldr
description: Write a TL;DR of the current session. Use when the user runs /tldr.
disable-model-invocation: true
---

# TL;DR

Write a TL;DR of the whole session so far. Do not summarize only the last reply.
Do not use tools. Use only the conversation context.

## Rules

1. Write three sections. Omit a section that has no content.
   1. What you did: a TASK line and a STATUS line. For many things, describe the overall task in 10 words or less.
   2. What you need from me: a numbered list. Start each item with a label, such as CONFIRM or PROVIDE. Write each item as a short question, with the reply options in brackets. Use 10 words or less in each item. Do not add "or tell me what's wrong".
   3. Other relevant information: the key points of the session, and other facts that the user must know. Do not repeat items from sections 1 and 2.
2. Put two blank lines between the sections.
3. Write each bullet point in 30 words or less.
4. Put a line of 30 `\-` pairs above and below a bold `**TL;DR**` line. Do not use a heading.
5. Write nothing before or after the TL;DR.

## Format

```
\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-
**TL;DR**
\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-

TASK: {What you did}
STATUS: {Completed, Failed, or Partially Completed with Errors}


1. CONFIRM: {Short question}? [y/n]
2. PROVIDE: {Information that you need}?


- {Other relevant information}

\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-\-
```
