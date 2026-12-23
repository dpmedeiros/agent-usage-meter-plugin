# Usage Meter

Usage Meter is a Claude Code mod that shows your plan limits and context use in a band above the prompt. It estimates whether you will reach a limit before it resets, and can compact the conversation for you.

## Install

In a Claude Code terminal session, run:

```
/plugin install usage-meter --marketplace dpmedeiros/agent-usage-meter-plugin
```

Answer `y` to add the marketplace, press Enter to install for your user scope, then accept or change the automatic compaction threshold. The band appears without a restart.

From a shell, run:

```
claude plugin install usage-meter --marketplace dpmedeiros/agent-usage-meter-plugin
```

In the desktop app, open the Code tab, choose **+** next to the prompt box, then **Plugins**, **Add marketplace**. Enter `dpmedeiros/agent-usage-meter-plugin` and choose **Add plugin**.

The one-step install needs Claude Code 2.1.275 or later. The mod was tested on 2.1.357. Limits show only when Claude Code reports them, which is on subscription plans, or for a spend limit through a Claude gateway.

To update, refresh the marketplace and then the plugin:

```
claude plugin marketplace update agent-usage-meter-plugin
claude plugin update usage-meter@agent-usage-meter-plugin
```

To remove it, run `claude plugin uninstall usage-meter@agent-usage-meter-plugin`. To hide the band without uninstalling, run `/usage-meter off`.

## What the band shows

The band has two layouts. It starts collapsed, and the layout you pick is shared by all your sessions.

- **Collapsed** is one line: each limit as `5h 42% (2h 10m)`, then context as `Context 37%`. On a narrow window (below about 80 columns) the line wraps onto more rows. Nothing is cut off.
- **Expanded** gives each limit its own row with a bar, the percentage, `resets in 2h 10m` and a forecast. Context has a row with a bar.

Limits appear in the order `5h`, `Week`, `Spend`, when Claude Code reports them. A limit that has reset disappears. With none to show, the band says `limits not reported yet`.

Percentages are rounded to a whole number and may pass 100. Bars stop at full. A limit takes the warning colour from 75% and the error colour from 90%. Context does so from 50% and 80%.

### Forecast

For the 5-hour and weekly limits the band estimates your pace once a tenth of the window has passed:

- `on pace for 71%` is where use will stand at the reset if you keep going at the same rate.
- `runs out in 1h 30m` means the limit will run out before the reset. The limit takes the error colour, and the collapsed line shows this text too.
- `limit reached` means the limit is at 100% or more. `may have run out` means the estimated run-out time has already passed.

The spend limit has no known window, so it only ever shows `limit reached`.

### Saved readings

Claude Code reports limits only after the first reply of a session. Until then the band shows the last reading it saved, followed by `as of 47m ago`. Once Claude Code reports limits, the note goes away.

## Buttons

- **Compact** compacts the conversation. It returns at once, because a compaction takes a while. If a turn is running, you get a toast asking you to wait for the turn to finish. If Claude Code skips the compaction, the toast gives its reason.
- **Auto off** or **Auto 30%** turns automatic compaction on and off for the current session.
- **Expand** or **Collapse** switches the layout.

## Automatic compaction

It is off in a new session. When it is on, the conversation is compacted after a turn finishes with context use at or above the threshold. Turning it on never compacts by itself. Subagents never trigger it.

A turn you interrupted, or one that ended in an error or a refusal, never triggers it. The next answered turn does.

Before each request the mod checks the saved on/off value, so `/usage-meter off` in another session applies at once. If the value cannot be read, the mod uses this session's own.

Claude Code may refuse to compact while a turn is still ending. The mod then tries again every second, five tries in all. It gives up silently after that, or as soon as a new turn starts or you turn automatic compaction off. Turning it off, or `/usage-meter off`, stops the tries before the choice is saved, however slow the save is. If Claude Code skips the compaction, you get a toast and no new try until the next turn finishes.

The setting belongs to the session ID, so it survives a restart and `/resume`. While Claude Code runs, the mod remembers the setting of each session it has met. In the store it keeps the 100 most recently used sessions, and drops those unused for 90 days. An open session refreshes its own entry once a day.

## Command

`/usage-meter` takes one request:

| Request | What it does |
| --- | --- |
| `on`, `off` | Shows or hides the band in all sessions. `off` also pauses automatic compaction, and keeps each session's setting. |
| `status` or nothing | Says whether the band is on and what automatic compaction is set to. |
| `auto on`, `auto off` | Turns automatic compaction on or off for this session. `auto on` uses the session's last threshold. |
| `auto 45` | Turns it on at a threshold from 15 to 99. It takes exactly two digits. |

Requests are lower case. Anything else answers with the usage line and changes nothing.

## Setting

`autoCompactPercent` is the context use, from 15 to 99, at which automatic compaction compacts. The default is 30. A value that is not a whole number in that range counts as 30. A threshold you set with `auto` or the Auto button wins over it for that session.

## Known limits

- The forecast assumes your pace stays steady. It learns nothing about your usual rhythm.
- Context has no figure before the first reply or just after a compaction, so the band shows `Context —`. The band reads the figure from Claude Code as it draws, so after a compaction it updates at once, and after `/clear` or `/resume` within a minute.
- Times refresh once a minute. The band's on or off state and layout reach other open sessions within a minute too.
- Between sessions, the last choice to be saved wins. A choice that could not be saved applies in its own session, and is saved when the store works again, even over a choice another session saved meanwhile.
- If Claude Code's store cannot save a choice (`on`, `off`, the layout or an automatic compaction setting), this session keeps what you chose, and an older saved value never replaces it. A hot reload of the mod keeps the choice, and the mod tries to save it again every minute. The choice is lost when Claude Code restarts, and other sessions do not see it until it is saved.
- A store or usage call that hangs delays only the work that needs it. It does not hold up the start of a session, a prompt, a turn or the drawing of the band. Until a session's saved automatic compaction setting has been read, the band shows `Auto off`. `status`, `auto on` and the Auto button read it first, and wait for that one read only, never for a save. If it cannot be read, they use `Auto off` and the default threshold. The Auto button does what its label offered: `Auto off` turns automatic compaction on and `Auto 45%` turns it off, even if the saved setting has changed since.
- Both layouts and manual compaction (the Compact button) have been seen in a live terminal session. Automatic compaction and the desktop app have not.

## Privacy

The mod makes no network requests, starts no processes, reads no files and calls no model. It never reads your conversation, prompts or tool input. It takes its figures from Claude Code, and stores only its own settings and the last limits reading through Claude Code's mod store.

## Development

[docs/requirements.md](docs/requirements.md) defines this first version. To run the mod from a clone, without installing it:

```
claude --plugin-dir ./agent-usage-meter-plugin
```

To test and check it:

```
claude plugin test .       # unit tests and acceptance tests
claude plugin validate .   # manifest, hooks and types
```

The pure rules live in `hooks/limits.ts`, `hooks/context.ts`, `hooks/format.ts`, `hooks/compaction.ts` and `hooks/command.ts`. The rest of `hooks/` connects them to Claude Code: `compact-request.ts` is one request to compact, from the button or from `auto-attempts.ts`, which decides when and how often to ask. `acceptance/` holds the acceptance suite, which this repository treats as read-only.

## License

Apache License 2.0. See [LICENSE](LICENSE).
