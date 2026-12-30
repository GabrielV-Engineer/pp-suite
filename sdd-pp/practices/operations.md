# How a version is deployed and watched

## Before

- Deploy what is closed and merged, a few slices at a time: the smaller the change, the easier it is to find what broke.
- Not at a moment when nobody can look at it for the next half hour.

## After, in this order

1. **The errors since the deploy.** Read where this project logs them (its own command, the platform's log, a tracker): a new error, or a known one that
   is now more frequent.
2. **The path that matters most** to the people who use it, once, on the version in service, without leaving data behind.
3. **What this version changed**, once.

## What is urgent

- **Go back now:** it does not answer, people cannot finish what they came for, or data is lost or shown to someone else.
- **Fix next, as a slice:** an error in one page or in few uses, with another way to do the same.
- **Debt:** nobody notices, or there is a workaround and waiting costs little.
