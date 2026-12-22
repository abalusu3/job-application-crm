# jobtrack

Local job application tracker. See [AUTOMATION.md](AUTOMATION.md) for the automation plan.

    npm install
    npm run dev        # then open http://127.0.0.1:5173
    npm test
    npm run typecheck

## Tailoring resumes with Claude

Claude tailors resumes through jobtrack's MCP server, using your own Claude plan. Connect it once, from this folder.

Claude Code:

    claude mcp add --scope user jobtrack -- "$PWD/node_modules/.bin/tsx" "$PWD/server/mcp.ts"

Claude desktop app: in its MCP server config, add (use the full paths; `which node` prints the first):

    { "mcpServers": { "jobtrack": {
      "command": "/full/path/to/node",
      "args": ["/full/path/node_modules/tsx/dist/cli.mjs", "/full/path/server/mcp.ts"]
    } } }

Then, on the Resume screen, upload your PDF and ask Claude to "set up my jobtrack profile from my resume".
Claude can read your profile and queued jobs and save drafts. It can't apply, delete, or change a confirmed profile.
Your resume text is sent to Claude when it uses these tools.

Your data is in `data/jobtrack.db` (not committed to Git). Stop the app before copying it as a backup.
