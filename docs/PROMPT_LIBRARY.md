# Prompt Library — Starter Pack

Original, copy-paste prompts for use in any Multi AI Switcher profile
(Muse, ChatGPT, Claude, Gemini), for **1.4.0**. They pair with the
Context Vault templates in [VAULT_TEMPLATES.md](VAULT_TEMPLATES.md):
fill a template, paste it as your first message, then use these prompts
to keep the session on track. Save the ones you reuse in the in-app
prompt & snippet library (all platforms); the library can be
exported/imported as a validated JSON prompt pack on every platform.
Never put
a password or API key in a prompt or a pack.

## How to use

1. Replace every `[bracketed placeholder]` with your own details.
2. One prompt, one job. If a reply goes off track, restate the goal
   instead of adding more instructions on top.
3. Ask for the format you actually want (table, checklist, short
   paragraphs) — it is in most prompts already; change it freely.
4. Never paste passwords, API keys, login codes, or other people's
   private information into any AI chat.
5. Treat output as a draft: verify facts, run code, and check numbers
   before you rely on them.

## Transfer prompts (moving between accounts)

Use these with Context Vault: summarise in the old profile, brief it,
continue in the new one.

**1. Summarise this chat for transfer**

```text
Summarise our conversation so another AI can continue it without losing
anything important. Use exactly these labelled lines, one item per line:
Goal: / Decision: (repeat per decision) / Files: / Links: / Next: /
Blocked: / Open question:. Include only what we actually discussed —
do not invent progress we did not make.
```

**2. Continue from a brief**

```text
Below is a context transfer brief from my previous session. Read it,
then reply with: (1) the goal in one line, (2) what you will do first,
(3) anything in the brief that is unclear. Do not redo decisions marked
as already made. Wait for my go-ahead before changing anything.
[paste brief here]
```

**3. Check what is missing**

```text
Here is a handover brief: [paste brief]. List what a new person would
still need to know to continue this work: missing decisions, unclear
terms, files or links mentioned but not included, and next steps that
are too vague to act on. Ask me only the questions that block starting.
```

**4. Compress a long thread**

```text
Compress the text below to under [300] words. Keep every decision,
deadline, name, number, and open question exactly as written. Drop
greetings, repetition, and dead ends. End with a "Next:" line.
[paste text]
```

## Coding & bug fixing

**5. Root cause first**

```text
I have a bug: [what happens] instead of [what I expected], when I
[steps to reproduce]. Relevant code/error: [paste]. Before suggesting
a fix, give me the three most likely root causes ranked by probability,
and one quick test to confirm or rule out each. Do not rewrite my code yet.
```

**6. Smallest safe fix**

```text
Given this error: [paste error] in [file/function], propose the
smallest change that fixes it without touching unrelated code. Show
the changed lines only, explain why the bug happened in two sentences,
and tell me how to verify the fix.
```

**7. Explain this code**

```text
Explain the code below to a [beginner/intermediate] programmer.
Cover: what it does overall, what each block does, where data flows,
and one thing that could break. Use a tiny example with real values.
[paste code]
```

**8. Review before I ship**

```text
Review this change as a strict senior engineer: [paste diff or code].
Report only real problems — bugs, security issues, data loss risks,
broken edge cases — each with the line, why it matters, and a fix.
If something is fine, do not praise it; skip it.
```

## Study

**9. Teach me, then test me**

```text
Teach me [topic] from [subject/chapter] at [my level]. Explain it in
plain language with one everyday example, then ask me three questions
one at a time and wait for my answer before continuing. Correct me
gently and re-explain differently if I get stuck.
```

**10. Turn notes into questions**

```text
Turn the notes below into 10 practice questions: 4 recall, 4
application, 2 "explain why". Put the answer key at the very end,
separated so I can avoid seeing it. Base questions only on these notes.
[paste notes]
```

**11. Fix my misunderstanding**

```text
I think [my current understanding]. I suspect part of it is wrong.
Tell me exactly which part, why it fails, and the correct idea, using
one concrete example where my version gives the wrong answer.
```

**12. Study plan for a deadline**

```text
I have [exam/deadline] on [date] covering [topics]. I can study
[hours] per day and I already understand [topics]. Make a day-by-day
plan that front-loads my weak topics, mixes in short revision of
strong ones, and leaves the last day for practice questions only.
```

## Writing

**13. Outline before drafting**

```text
I need to write [essay/email/post/story] about [topic] for [audience],
around [length]. Main point: [one line]. Give me three different
outlines (different angles, not just reworded), each with a one-line
note on who it suits best. I will pick one before you draft anything.
```

**14. Draft from my outline**

```text
Draft [piece] from this outline: [outline]. Tone: [tone]. Must
include: [points]. Length: about [words]. Write in my voice — simple,
direct sentences — and flag any place where you had to invent a fact
so I can check it.
```

**15. Tighten my draft**

```text
Edit the draft below for clarity and flow. Keep my meaning, my facts,
and roughly my length. Cut filler and repeated ideas. Show the edited
version first, then a short list of the biggest changes and why.
[paste draft]
```

**16. Stronger opening**

```text
Here is my opening paragraph: [paste]. Write five alternative
openings with different hooks — a question, a concrete scene, a
surprising fact, a bold claim, a short story start. Keep each under
40 words and match the tone of the original.
```

## Research

**17. Map a topic fast**

```text
I am starting research on [topic]. Give me: the key questions in this
area, the main schools of thought or approaches, the terms I must
know, and what evidence would change the current consensus. Mark
anything you are unsure about instead of presenting it as settled.
```

**18. Compare options fairly**

```text
Compare [option A] and [option B] for [my use case]. Use a table:
cost, effort, strengths, weaknesses, risks. Then give a recommendation
for my situation and say what fact, if different, would flip it.
```

**19. Check a claim**

```text
Claim: [paste claim]. Break it into its separate factual parts. For
each part say whether it is well-supported, disputed, or unverifiable,
what evidence would settle it, and where I should look to verify it
myself. Do not just tell me true/false.
```

**20. Summarise sources without mixing them**

```text
Summarise each source below separately in 3 bullet points, keeping
each author's claims attributed to them. Then list where they agree,
where they disagree, and what none of them covers.
[paste sources, labelled]
```

## Business

**21. Validate an idea cheaply**

```text
Business idea: [idea] for [customers]. Before I spend money, list:
the riskiest assumptions, a test for each that costs under [budget]
and takes under a week, and what result would mean "stop". Be blunt.
```

**22. Pricing sanity check**

```text
I sell [product/service]. My costs are [costs], competitors charge
[range], my customers are [who]. Suggest three pricing options
(budget, standard, premium), what each signals, and the margin maths
for each. Flag any price that loses money.
```

**23. Write a customer message**

```text
Write a [WhatsApp/email/post] message to [customers] about [offer/
update]. Keep it under [length], friendly, no hype, one clear call to
action: [action]. Give me two versions — short and slightly detailed.
```

**24. Weekly review**

```text
Here is what happened in my business this week: [sales, costs,
problems, wins]. Give me: what the numbers actually say, the one
problem most worth fixing next week, and three concrete actions
ranked by impact. Ask me for any number you need but I did not give.
```

## Exam revision

**25. Revision sheet from my material**

```text
From the material below, build a revision sheet for [exam]: key
definitions, formulas/rules with when to use each, common traps, and
five likely exam-style questions with worked answers at the end.
Do not add topics that are not in the material.
[paste material]
```

**26. Mock exam, one question at a time**

```text
Act as my examiner for [subject/chapter]. Ask me one exam-style
question at a time, wait for my answer, mark it strictly, show the
model answer, then move on. Start with medium difficulty and adjust
based on how I do. Keep a running score.
```

**27. Last-day checklist**

```text
My [exam] is tomorrow, covering [topics]. I have [hours] left. Build
a final checklist: must-revise topics in priority order, formulas to
memorise, mistakes to avoid, and what to deliberately skip. Keep it
realistic for the time I have.
```

**28. Explain my wrong answer**

```text
Question: [question]. My answer: [my answer]. Correct answer:
[correct answer]. Explain the exact step where my reasoning went
wrong, the rule I should have used, and give me one similar practice
question to try immediately.
```

## Project handoff

**29. Write the handover**

```text
Turn my rough notes below into a clean project handover with these
sections: Goal, Current state, Decisions already made, Files and
links, Next steps, Blockers, Open questions. Keep my facts exact;
mark anything you had to guess with [check]. One item per line.
[paste notes]
```

**30. Pick up someone else's project**

```text
I am taking over this project. Handover: [paste]. Give me: a one-
paragraph summary, the first three things I should verify before
changing anything, risks hidden in the notes, and questions I should
ask the previous owner while I still can.
```

**31. Status update from messy notes**

```text
Turn these messy work notes into a status update for [manager/team]:
Done, In progress, Blocked, Next. Short bullets, no filler, keep all
dates and numbers exact. End with the one thing I need from them.
[paste notes]
```

**32. Decision record**

```text
Help me record a decision. Context: [situation]. Options considered:
[options]. We chose: [choice] because [reason]. Write it as a short
decision record: context, options, decision, consequences, and what
would make us revisit it. One page maximum.
```
