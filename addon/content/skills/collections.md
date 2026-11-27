---
name: collections
description: Resolve, create, rename, trash, and change collection membership with typed tools and exact scope.
---

# Collections

Use `listCollections` to inspect or resolve collection identities. Similar names and duplicate paths
must remain distinct until a unique collection ID is known.

Use `createCollection` for one collection and `renameCollection` for a resolved collection. Use
`trashCollection` for removal; permanent deletion is unavailable.

Use `moveItemsToCollection` when the destination already exists. `move:false` adds membership while
preserving every existing collection. `move:true` requires `fromCollectionId` and removes only that
source membership. Never interpret "add to collection" as a move.

Use `ensureCollectionAndMoveItems` when one atomic operation must create a missing destination and
place items into it. Prefer a complete result set for large searches. Keep frozen Reader/current
items separate from an unrelated selected collection, and report any target that was not eligible.
