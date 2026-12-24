# How settings are held

Two review rounds found the same kind of defect: a setting had several copies, and an old one won. The copies were process memory, `$.state`, `$.store` and a separate unsaved marker. This design leaves one copy that decides.

## Rules

1. **`$.state` decides.** Within a running session, the switch, the layout and each session ID's automatic compaction setting are read from `$.state`. It survives a hot reload; process memory does not, so no setting or marker is kept in process memory.
2. **The unsaved marker is part of the value.** Each held value records whether it still has to be saved. Both change in one `update`.
3. **A choice is held first.** `on`, `off`, the layout and `auto` changes write `$.state` before any store access. Turning automatic compaction off does not need the stored threshold first; the threshold is kept or filled in when the setting is saved.
4. **Store work for settings runs one step at a time.** Saves and refreshes share one queue in the process, so a refresh cannot overlap a save and saves land in order. A save writes the value held when it runs. It clears the marker only if that value is still held. Loading a session's setting is only a read, so it does not join the queue. It fills in the held value only if there is none, inside one `update`.
5. **A refresh never replaces an unsaved value.** This is checked inside the `update` that would replace it.
6. **Requests check again.** Just before each automatic request, check the saved switch (R18), then the held switch and this session's held setting, with no store access between the last check and the request.
7. **The store holds nothing up.** Drawing, `session.start` and turn hooks do not wait for the store. `status`, `auto on` and the `auto` button may wait for one read of a setting that is not loaded, never for the queue. A session known to have no saved setting is held as loaded. Turning automatic compaction on without a number, by command or button, reads again when no threshold is held.
8. **A later choice is recognised by a count.** Each session's held setting carries `choices`, which every automatic compaction choice for that session raises by one. Loading, saving and clearing the marker leave it alone, and a missing count means none. A choice that waited for a read, such as `auto on` without a number, records the count first and changes nothing if the count differs inside the `update` that would write it (R25). The count is in `$.state`, so it needs no new shape: a value held before a hot reload counts as none.

If the store hangs, the queue waits. Held values still apply, and nothing is lost that could have been saved.

## Alternatives considered

- **Patch each finding.** Keep the unsaved marker in `$.state`, stop attempts twice and count landed saves. Smaller now, but it adds three more synchronisation rules to the four that failed.
- **Exempt hot reloads from R16.** This avoids one finding by letting `off` undo itself, which is the behaviour R16 exists to prevent.
- **Use only `$.store`.** One copy, but a failed or slow store would then decide what the band shows, against R16 and C3.

## What it replaces

The `memory` map, the `unsaved` map, the `writes` counter and `isSyncing`. The reading saver can use the same queue.
