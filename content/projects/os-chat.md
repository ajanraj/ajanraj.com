OS Chat is an open-source alternative to T3 Chat. It puts more than 50 AI models in one app, and you can host it yourself.

It also does more than chat. Connect Gmail, Google Calendar, Notion, GitHub or Slack, and you can ask it to get things done there.

## Work that runs without you

```mermaid
flowchart TD
accTitle: What a background agent does
accDescr: A schedule starts a background agent, which uses an AI model and your connected apps, and then emails you.
A[Your schedule] --> B[Background agent]
B --> C[AI model]
B --> D[Your apps]
C --> E[Email when it is done]
D --> E
```

A background agent runs once, every day or every week, in your own timezone. It emails you when it finishes and keeps a log of every run.

## Chats you can find again

You can branch a conversation from any answer, pin the ones that matter and search the full text of the rest. Profiles keep work and personal chats apart, each with its own settings.

## How I build it

Almost entirely with coding agents, including the move from Next.js to TanStack Start. I wrote about that in [The Rise of Agents](/writing/rise-of-agents).
