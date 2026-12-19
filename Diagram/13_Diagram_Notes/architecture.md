# System overview

The components of ArchTime, the third-party services it calls and the main data flows. Every box below exists in the
repository: the client tier is `FE/`, the application tier is `BE/src` (layered: presentation → application → domain,
with infrastructure behind interfaces), and each external service is called from the file named in the table.

```mermaid
flowchart LR
  subgraph Actors
    DA["Developer / Analyst<br/>owner · maintainer · member · viewer<br/>(roles per workspace)"]
    ADM["System Administrator"]
  end

  subgraph Client["Client tier · FE/ · React 19 + TypeScript SPA (Vite)"]
    UI["Pages<br/>workspaces · architecture map · compare · evidence<br/>AI mentor · learning · organizations · My work<br/>maintainer pages · administration"]
    APIC["API modules<br/>features/*-api.ts"]
  end

  subgraph Server["Application tier · BE/ · Node.js + Express + TypeScript"]
    PRES["Presentation<br/>routes · controllers · JWT auth<br/>rate limits · Swagger"]
    APP["Application<br/>use cases · ProjectAccessPolicy"]
    DOM["Domain<br/>clustering · component matching<br/>MoJoFM · evaluation · mining plan"]
    INFRA["Infrastructure<br/>Mongo repositories · MiningService (in-process job queue)<br/>ArchitectureService · LLM registry · e-mail · PDF reports"]
  end

  DB[("MongoDB<br/>accounts · organizations · projects<br/>snapshots · mappings · workspaces · AI runs")]
  CACHE[("mining-cache/<br/>local clones of repositories")]

  subgraph External["Third-party services"]
    GHO["GitHub OAuth + REST API<br/>sign-in, verified e-mail"]
    GIT["Git hosts over HTTPS<br/>GitHub · GitLab · Bitbucket"]
    LLM["LLM providers<br/>Anthropic Claude · OpenAI-compatible<br/>(Gemini, Groq, …)"]
    SMTP["SMTP server<br/>Nodemailer"]
  end

  DA --> UI
  ADM --> UI
  UI --> APIC
  APIC -->|"HTTPS · JSON · JWT"| PRES
  PRES --> APP
  APP --> DOM
  APP --> INFRA
  INFRA -->|"documents"| DB
  INFRA -->|"clone · fetch · checkout"| GIT
  INFRA -->|"working copies"| CACHE
  INFRA -->|"OAuth code exchange"| GHO
  INFRA -->|"file paths · import graph<br/>commit metadata · questions"| LLM
  INFRA -->|"OTP · password reset<br/>invitations"| SMTP
```

| Third-party service | Purpose | Data sent | Called from |
|---|---|---|---|
| GitHub OAuth + REST API | Sign in with GitHub | OAuth code; reads the user's verified e-mail | `BE/src/infrastructure/services/GitHubIdentityService.ts` |
| Git hosts (HTTPS) | Clone and fetch the analysed repositories | Repository URL; the access token as an HTTP header for private repositories | `BE/src/infrastructure/services/MiningService.ts` |
| Anthropic Claude | Name and refine components; answer mentor questions | File paths and import edges; commit metadata, change summaries and changed file paths; the user's question. No source code. | `BE/src/infrastructure/llm/ClaudeClient.ts` |
| OpenAI-compatible providers | Same as above, for models an administrator adds | Same as above | `BE/src/infrastructure/llm/OpenAiCompatibleClient.ts` |
| SMTP (Nodemailer) | Verification codes, password reset, invitations | Recipient address and the message | `BE/src/infrastructure/services/NodemailerEmailService.ts` |
