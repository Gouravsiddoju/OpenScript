# Collaborator working copies

Co-writers edit a private working copy in the screenplay editor. Changes autosave to the server and appear in the owner’s Takes panel. The main script stays unchanged until the owner accepts a change. Co-writers can switch to the read-only main script and back to their copy.

Owners can compare, accept or reject individual scenes. Added and removed scenes are reviewed individually. Reordering scenes or changing text before the first scene is reviewed as a script-structure change. If the main scene changed since the copy was based on it, merging is blocked to protect the newer version.

The owner can edit their script directly in the screenplay editor. **Review changes** shows suggestions alongside the current script. **Change history** shows accepted suggestions and offers **Restore previous version** with confirmation. Restoration preserves edits to other scenes and is blocked if the affected scene has changed since the suggestion was accepted. Changes involving scene order, additions or removals require the entire script to match the accepted version before restoration. History is recorded for suggestions accepted after this feature is deployed.

Working copies use optimistic version checks. If another session or a review changes a copy, the editor preserves the unsynced local backup and offers recovery after reload. Restoring that backup can reintroduce previously reviewed changes, so review it before saving.

The database initialization path creates the `script_working_copies` table and its unique document/author index. Deploy the API and web changes together. Live editing of the main script by co-writers is disabled for existing and new projects.
