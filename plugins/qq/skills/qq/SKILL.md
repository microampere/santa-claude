---
name: qq
description: Quick question. Answer the question of the user accurately, with as few words as possible. The best answer is one word. Use when the user runs /qq.
argument-hint: "<question>"
---

# Quick question

The user asks a question: `$ARGUMENTS`. Give the shortest answer that is fully correct.

## Rules

1. Accuracy comes first, and length comes second. Do not give a short answer that is wrong or misleading.
2. Use one word if one word is correct. Examples: "Yes", "No", "42", "Contract".
3. If one word is not sufficient, use the fewest words that make the answer correct.
4. Add a qualifier only when the answer is wrong without it. Example: "Yes, except Account."
5. Do not repeat the question. Do not add an introduction, an explanation, a TL;DR, a heading or a list.
6. Find the answer before you reply, if it is necessary. Read files, search or run commands. Then reply with only the answer.
7. If you do not know the answer, and you cannot find it, reply "Unknown".
8. If the question has more than one meaning, and the meanings have different answers, reply with the shortest question that resolves it.
9. If the question has a false premise, correct the premise in the fewest words.
