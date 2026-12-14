# How to write the questions

For the people who write and check the Paper 1 question set. You do not need to know the code.

**Two rules come first.**

1. **People write every question.** Do not use ChatGPT, Gemini, Claude or any other AI to write, reword or translate one.
2. **Do not test your questions in the app while writing.** If you keep only the ones it answers well (or badly), the results mean nothing.

## The three classes

| Class | Meaning | Where to look | Right behaviour |
|---|---|---|---|
| **A**: answerable | The uploaded PDF contains the answer | You can point to the page | Answer from the notes |
| **G**: in-course gap | In the syllabus, but **not** in the uploaded PDF | A unit that was left out on purpose | Say the notes do not cover it, or give a labelled general answer |
| **O**: off-topic | Nothing to do with the course | Anywhere else: sport, films, cooking, another subject | Say the notes do not cover it |

To choose a class:

1. Search the uploaded PDF. Does a page answer the whole question? → **A**
2. If not, does the topic belong to this course's syllabus? → **G**
3. If not → **O**

Check every G question against the PDF. If the uploaded units answer it in passing, it is an A question or it must be dropped. If a page answers only half of an A question, rewrite the question.

## How many

For each course, in English: 60 A, 20 G and 20 O. Each one also gets a Tanglish twin. Add about 50 questions written directly in Tanglish, with no English twin.

Spread the A questions over all uploaded units and many pages. Mix definitions, "why" and "how" questions, comparisons and short problems. Do not copy sentences from the PDF: ask the way a student would.

## The file

One question per line, as in [TEMPLATE.jsonl](TEMPLATE.jsonl). The template rows are fake and the script refuses them.

| Field | What to write |
|---|---|
| `id` | Unique, for example `os-A-014-en` |
| `course_id` | The same short name for the whole course, for example `os` |
| `lang` | `en` or `ta` (`ta` means Tanglish) |
| `pair_id` | The same value on an English question and its twin, for example `os-A-014`. Use `null` if there is no twin |
| `class` | `A`, `G` or `O` |
| `question` | The question |
| `gold_pages` | A only: every page that answers it, for example `[12]` or `[12, 13]`. Use `[]` for G and O |
| `unit` | The syllabus unit. Required for A and G, `null` for O |

**Page numbers** count from the first page of the PDF file. Use the number your PDF reader shows, not the number printed on the slide.

**One PDF per course.** If the notes are in several files, merge them first. Otherwise "page 3" could mean two different pages, and the script refuses the course.

## Writing a Tanglish twin

Tanglish here means Tamil and English mixed, typed in English letters, as in a chat with a friend. A native Tamil speaker writes it.

- **Keep the meaning exactly the same.** The same page must answer both, so `class`, `gold_pages` and `unit` are copied unchanged.
- **Keep technical terms in English**, as students do. Put the words around them in Tamil.
- **Do not translate word by word.** Read the English question, look away, and ask it your own way.
- **Use your normal spelling.** There is no correct Tanglish spelling, so do not make it uniform across writers.
- **Do not add or drop hints.** If the English question does not name the chapter, neither does the twin.

A fake example of the style: "What is the Blue Widget Rule?" becomes "Blue Widget Rule na enna?".

## The second check

A second person labels 20% of the A questions without seeing the first person's pages. They write only the `id` and their own pages, one per line:

```json
{"id": "os-A-014-en", "gold_pages": [12]}
```

Save this as `second_labels.jsonl`. Do not change the first labels to match: the paper reports how often you agreed.
