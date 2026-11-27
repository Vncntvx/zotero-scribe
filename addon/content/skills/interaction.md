---
name: interaction
description: Handle missing user input and blocked capabilities without native dialogs or fabricated progress.
---

# User Interaction

The typed protocol has no general-purpose form or native-dialog action. Do not invent one and do not
use a write tool as a question prompt.

If a required value cannot be inferred from the user goal, frozen environment, or a registered read,
finish with a concise question that names the missing value. If a capability is unavailable, say
what cannot be done and why. Registered write tools provide their own inline approval UI; never ask
for the same approval in a separate step.
