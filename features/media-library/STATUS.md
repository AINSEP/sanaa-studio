# Media Library status

- Built asset staging and import, reads by ID and name, rename, move, recoverable Trash, nested folders and cycle detection.
- Original bytes are content-addressed. Derived records retain source IDs, operation and parameters. Imports can replay by stable ID after the upload is released.
- SQLite and memory repositories share a contract suite. Browser content transport supports byte ranges.
- Next work includes a reviewed retention and blob reclamation policy, project scopes, bulk actions and large-library search indexing. Trash currently retains files until the owner manages local data.
