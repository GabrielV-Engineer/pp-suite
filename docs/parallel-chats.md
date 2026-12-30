# Several chats at once

One chat builds one slice at a time. To build two or three at once, give each slice its own folder with a git worktree, and open one chat in
each. If one slice at a time is enough for you, you need nothing on this page.

You create the folders, join the finished work and remove the folders. pp-suite keeps two chats from building the same slice or taking the
same number for a debt entry or a change request, as long as the folders are on the same computer.

## Before you start

- **Choose slices that touch different parts.** `ppc next` lists what is ready. Two slices that edit the same files can both close, and then
  you settle the conflict.
- **Commit what is pending on the main branch.** A new folder starts from a commit, so it lacks an approval that is not committed yet.
- **Start with two.** Three light slices at once worked in our trial. The limit is you: every chat stops to ask you things.

## 1. Make a folder for each slice

Keep the first folder on the main branch and build in the others. Git allows a branch in one folder only, so if a slice's folder holds the main
branch, the first one cannot join anything.

```bash
git worktree add ../my-app-SL-006 -b slice/SL-006 main
```

Open each folder in its own window and name the slice in the chat: `/pp SL-006`. Two chats in one window share a folder, and the second one
would find the first one's slice.

`claude --worktree` also makes the folder, but it starts from the branch on the remote. If you have closed slices you have not pushed, use the
command above, or set `worktree.baseRef` to `head` in Claude Code's settings.

## 2. Bring what git leaves out

A new folder has only what git tracks. The rest is missing, and tests can fail for that reason alone:

| Missing | What to do |
|---|---|
| Dependencies (`node_modules`, `.venv`) | Install them in the new folder |
| `.env` and other ignored settings | Copy them |
| Large ignored files, such as models or test data | Link them: `ln -s <first folder>/data/models data/models` |

Remove such a link before the slice closes if `git status` shows it. A `.worktreeinclude` file copies ignored files for you, but only into the
folders Claude Code makes.

If a project was set up before 2026-12-29 and has a `.venv`, run `ppc init --update --apply` in the first folder and commit the result.
Until then the guard does not start in a new folder, and nothing says so.

## 3. While they build

- **To see who has what,** run `ppc next` in any folder. It names the slices open or closed in the others and does not offer them.
- **Changing the design.** Do it in one folder and commit it to the main branch. `ppc reread --all` leaves out a slice open in another folder.
  That slice receives the change when it brings the main branch in, and you say there that you read it. If the change touches what that slice
  is building, close the slice first.
- **Things the folders share.** Two apps on the same port, one local database, the clipboard and the screen are shared by every folder. So is
  `git stash`: a chat can see and drop what another one saved.

## 4. Join each slice when it closes

A slice brings the main branch in before its audit and runs all the tests with it, so what two slices break together shows up there. The
agent settles a conflict in `.sddpp/map/map.md`, a file `ppc` writes, and stops for any other.

When it closes, from the first folder:

```bash
git merge --no-ff slice/SL-006
ppc check-git
```

Join each one as soon as it closes: the next to close then brings it in and tests with it. If your project joins through pull requests, open
one for the branch instead.

## 5. Remove the folder

**Look at the screenshots first.** Those of the real app are in `.sddpp/ui-checks/`, git ignores them, and they go with the folder without a
warning. Copy the ones you want to keep.

```bash
git worktree remove ../my-app-SL-006
git branch -d slice/SL-006
```

Git refuses to remove a folder with uncommitted work, or to delete a branch that was not joined. It says nothing about ignored files.

## What was tried

On 2026-12-29 three chats built three light slices of a real project at once, and later two chats built two more. All five closed. What went wrong, and what changed because of it, is in the
[plan](parallel-plan.md#what-the-trial-with-real-chats-showed). Not tried: strict slices with real chats, more than three chats, and two people.
