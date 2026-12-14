# AI agent policy

AI agents may help users understand, analyze, and work on this repository when the user asks but all actions and decisions must always be under the control and responsibility of a human user.

## Permitted work

At the user’s request, an agent may only:

- Read, summarize, and explain repository files.
- Analyze code, tests, configuration, and dependency manifests.
- Suggest changes, review proposed changes, and help debug issues.
- Edit files in the local working copy and run appropriate tests or other checks.
- Explain findings and changes to the user in the current interaction.

When the user explicitly requests it, an agent may also commit and push the specified changes, trigger repository CI workflows (including daily firmware releases), or publish build artefacts. Each action must stay within the scope of the request.

Agents should stay within the scope of the user’s request and avoid unrelated changes.

## Prohibited actions

An agent must not use the agent or its tools to communicate with people through the repository or other external services. In particular, it must not:

- Open, create, update, review, or merge pull requests automatically.
- Create or comment on issues, discussions, reviews, or other content.
- Automatically send messages, notifications, emails, or other communications on the user’s behalf.
- Push changes, trigger CI, or publish artefacts without an explicit user request.

The agent may prepare changes locally for the user to inspect. The user remains responsible for any external communication or publication.

## AI attribution

The project does not require or desire AI-use disclosures or AI co-author attribution. These only serve to provide advertising for AI companies, do not add value and do not absolve the user of responsibility. Do not add AI-disclosure statements or `Co-authored-by` trailers identifying an AI agent to commits or other project content.

## User review and responsibility

The user is responsible for all changes made with AI assistance. The user remains responsible for reviewing changes and deciding whether they are appropriate for use or publication. Agents should explain changes and flag anything they cannot accurately explain; they must not represent unreviewed changes as understood or approved by the user.

## Respect for project boundaries

Do not access unrelated repositories, accounts, or services. Do not disclose repository contents outside the current interaction or use them for purposes unrelated to the user’s request.
