# Stored keys: what to do when one cannot be read

For the administrator of a server. It also covers the three settings that decide what the AI and the previews can do:
model prices, the model for learning documents, and LibreOffice.

## What is encrypted, and with what

API keys of AI models, Git tokens of workspaces and organizations, Jira tokens and the copies of agent (MCP) tokens are
stored encrypted with `LLM_SECRET_KEY`, or with `JWT_SECRET` when that is not set. They can be read only with the key that
encrypted them.

- **Keep `LLM_SECRET_KEY` and `JWT_SECRET` for the life of the database**, and keep a copy where the team keeps its secrets.
- To **set `LLM_SECRET_KEY` for the first time** on a server that had only `JWT_SECRET`: leave `JWT_SECRET` as it is. It is tried by itself.
- To **change a key**: put the old one in `LLM_SECRET_KEY_PREVIOUS` in the same step (several are separated by spaces; a key
  that contains a space cannot be named there). A server older than this document does not know that setting.
- `LLM_SECRET_KEY_PREVIOUS` is only for reading. Nothing is encrypted again by itself: entering a key or token again stores it
  with the current key. Remove the old key when *Older key* is 0 for every kind.

If the key was lost or came out, do not search for it or try others. Put in new keys and tokens, and revoke the old ones at the provider.

## Seeing what is affected

*System administrator → System health → Stored keys and tokens* counts each kind: read with the current key, with an older
one, or not at all. It shows no key, no name and no project, and changes nothing. Only administrators can open it. It looks at
the 200 newest of each kind (`checked` says how many) and remembers the answer for 5 minutes.

What people see meanwhile: an AI request answers 503 "AI is not available now", a scan, a mining job or a Jira import says that
the stored token can no longer be read. No setting is named; the server log names the model.

## Putting it right

Without the old key, each one is entered again:

| Stored | Where |
|---|---|
| Key of an AI model | *AI models → Edit*: enter **API key**, save, then **Test**. An empty field keeps the old key. Do not delete the model: its history and the default stay with it |
| Git credential of an organization | The organization's credentials: replace the token |
| Jira token | The workspace's Jira connection: enter the token again |
| Personal Git token of a private workspace | **There is no place to enter it again.** What was mined stays. With the old key in `LLM_SECRET_KEY_PREVIOUS` it works again; otherwise make a new workspace, or use an organization credential |
| Agent (MCP) token | It still works. Only showing it again does not; make a new one if it has to be shown |

Afterwards: **Test** on the model gives *Working*; *Refine with AI* on a test workspace gives a proposal, which can be discarded; the mentor answers.

Entering a personal Git token again is proposed as separate work. It needs its own decision on who may do it, because the
token decides which code the workspace reads.

## Model prices

The AI credit is counted from the price entered for the model. An outside model with the price 0/0 is shown as **price not set**:
its runs are kept with their tokens, take nothing from the credit, and are counted apart. Enter what the provider charges, per
million tokens, or mark the model as free when it is. A price for cached input alone is refused. ArchTime knows no prices and does not guess. Earlier runs are not charged afterwards.

Sums say how many runs had no price (`unpricedRuns`). Runs from before this was kept are counted when their provider is Gemini or
Anthropic and their price was 0/0.

## When the default model cannot be used

Nothing is sent to another model unasked. Requests that name no model (the mentor, explaining a finding) answer 503 until the
default is put right or another model is made the default under *AI models*. For *Refine with AI* people can choose another model
themselves, if the administrator allows choosing. An organization with a default of its own is not affected. *System health*
says `default_model_down`, or `no_default_model` when models are enabled and none is the default.

## Answers that are cut off

Gemini 3 models reason before they answer, and the reasoning counts towards the limit on the answer. For them the server asks for
4096 tokens more than the answer needs. It is an upper limit, not a use: what was really used is charged, the reasoning as output.
A longer limit can count towards the provider's limit per minute. Other models keep their limit; one that reasons as well can still
be cut off in short answers, such as the explanation of a finding.

## The mentor on learning documents

Learning documents are answered only by a model **on the same computer as the API** (loopback address, provider
*OpenAI-compatible*). They are never sent to an outside provider, and there is no setting that allows it.

With Ollama next to the API:

1. `ollama pull <model>`; for pictures and scanned pages a model that reads images.
2. Add it under *AI models*: provider *OpenAI-compatible*, address `http://127.0.0.1:11434/v1`. Press **Test**.
3. Either let it read source code, or set `MENTOR_DOCUMENT_HOST=127.0.0.1:11434`.
4. To keep another model as the default, set `MENTOR_DOCUMENT_MODEL_ID` to the id of the local one. An organization that limits
   its models has to allow it too.

**On Render there is no such model.** A small plan has neither the memory nor a graphics card for one, and a model on
another machine is not "on the same computer". There the mentor says that documents need a local model; everything else it answers
as usual. To have it, run the API on a machine of your own.

## Previews of Word and PowerPoint

See [deployment-document-preview.md](deployment-document-preview.md).
