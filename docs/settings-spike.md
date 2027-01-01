# Trial of the settings panel

Done on 2026-12-31 with Claude Code 2.1.358, for SET-10 of the [plan](settings-plan.md). A small panel in a throwaway project wrote every
event to a log. The owner used it in VS Code. In the terminal it was driven through `tmux`, with real keys and mouse clicks.

**Result: the panel works in both places, so the plan goes on.**

| Question | VS Code | Terminal |
|---|---|---|
| Does it load from the project's `.claude/skills/`? | Yes, once the folder is trusted | Yes |
| Does it open while Claude works, without stopping it? | Yes, with a command running | Yes, and the command finished and was answered |
| Does it change place and keep the draft? | Yes, beside the chat and above the prompt many times | Yes: beside at 150 columns, above at 95 |
| Do buttons and lists arrive? | Yes | Yes, by mouse. A button was also pressed with the keyboard alone |
| Does a text field arrive? | Yes. The owner emptied it, and the empty text arrived | Yes, after the fix below |
| Does it find `ppc`? | Yes | Yes |
| Does it read the use of the plan? | Yes, both windows, but only after the first answer of Claude | Yes, from the start |
| Can the agent press *Save*? | Asked to, it said that it has no way to do it | Not tried |

<p align="center">
  <img src="images/settings/trial-terminal-wide.png" width="860" alt="The trial panel, real: in a wide terminal, beside the chat, with the draft saved.">
</p>

## What the real panel has to do

- **Text counts as it is typed.** In the first version, pressing *Save* without Enter saved the old text, and Enter left the field empty. Reading
  each change and drawing the field again after Enter fixed both in the terminal. The fix has not been tried by hand in VS Code.
- **An empty field is not a value.** The panel must not save an empty test command.
- ***Review and save* goes at the top of the compact form.** Above the prompt in the terminal there are 11 rows, and a button at the bottom is
  reached only by scrolling.
- **The limits say when the use is not known yet**, as in VS Code before the first answer.
- ***Save* needs a visible answer.** In VS Code it was pressed twice, three seconds apart.

## What this does not show

- That the agent said no is one answer of one model, not a protection. An agent with a shell could write the panel's files or drive another
  terminal. The guard rules of SET-12 are still needed.
- It was one machine, with Linux and a subscription. The API, macOS, Windows and a remote folder were not tried.
- In a session without a window (`claude -p`), a folder that was not trusted did not load the panel, and `/pp-settings` went to the model as text.

## The finished panel, in the terminal

The same day, in a throwaway project with the [example](../examples/todo-app)'s design and `ppc` from this branch:

- A profile was previewed, saved and read back from `.sddpp/standards.yaml`.
- Three slices were handed over with a limit of 80% of the week, when 82% was used. After Claude's next answer, the list was paused and the panel said why.
- *Stop* ended the list. At 95 columns the panel moved above the prompt, in its compact form.

Two faults were found and fixed: after *Change*, what was typed went to the chat instead of the field; and a profile that would change nothing
offered to save one change.
