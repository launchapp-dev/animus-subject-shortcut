# animus-subject-shortcut

Shortcut story subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-shortcut --signature-policy strict
```

## Configuration

Required environment:

- `SHORTCUT_TOKEN` (`SHORTCUT_API_TOKEN` is accepted as an alias)

Optional environment:

- `SHORTCUT_BASE_URL` defaults to `https://api.app.shortcut.com/api/v3`.
- `SHORTCUT_WORKFLOW_STATE_ID` sets the default workflow state for new stories.
- `SHORTCUT_PROJECT_ID` is a fallback create target when no workflow state id is configured.
- `SHORTCUT_READY_STATE_ID`, `SHORTCUT_IN_PROGRESS_STATE_ID`,
  `SHORTCUT_BLOCKED_STATE_ID`, `SHORTCUT_DONE_STATE_ID`, and
  `SHORTCUT_CANCELLED_STATE_ID` map Animus statuses to Shortcut workflow states.

## Subject Kind

This plugin serves `shortcut.story` subjects. Subject ids are shaped as:

```text
shortcut.story:123
```

The plugin maps Shortcut labels, owners, estimates, story types, workflow
state ids, projects, epics, iterations, groups, deadlines, and external links
into Animus subject fields and `custom` metadata.
