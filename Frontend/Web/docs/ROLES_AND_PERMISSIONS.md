# Roles & Permissions (Frontend)

Documents the server role system: custom roles with a name/color and a set of
permission flags, assignable to members. File:
[renderer.js](../app/js/renderer.js), the "Rollen & Mitglieder" modal
(`#server-roles-modal`) and the `canManageRoles()`/`canKickMembers()`/etc.
helper functions. Byte-for-byte identical to
[Windows' renderer.js](../../Windows/app/js/renderer.js), everything below
applies unchanged.

See also: [SERVERS.md](SERVERS.md) for what each permission actually gates.

## The permission model

Nine fixed permission ids (`Permissions.All` on the backend), each a plain
string stored per-role in a `RolePermission` join row:

| id | grants |
|---|---|
| `send_messages` | post in text channels |
| `delete_messages` | delete other members' messages |
| `manage_roles` | change which roles a member has |
| `manage_channels` | create/rename/delete channels |
| `kick_members` | remove a member |
| `ban_members` | ban/unban a member |
| `create_invite` | create invite links/direct invites |
| `manage_server` | edit server name/description/icon |
| `administrator` | implies every permission above |

The **owner** always has every permission implicitly (`Server.OwnerId`
check), regardless of roles, see
[SERVERS.md](SERVERS.md#joining-leaving-invites) for how ownership itself
can move between members. Everyone else's effective permissions are the
union of every role assigned to them *plus* every role marked `IsDefault`
(which applies to all members automatically, with no explicit assignment;
every server gets one such role, "Mitglied", when it's created).

```mermaid
flowchart LR
    A[Am I the owner?] -- yes --> Z[All permissions]
    A -- no --> B["GET /servers/id/members/me/permissions"]
    B --> C["Union of:<br/>roles explicitly assigned to me,<br/>every role with IsDefault=true"]
    C --> D{"administrator<br/>in that set?"}
    D -- yes --> Z
    D -- no --> E["myPermissions Set, checked by<br/>canManageRoles/canKickMembers/canBanMembers/canAssignRoles"]
```

The client never computes permissions itself, it always asks the backend
(`GET /servers/{id}/members/me/permissions`, called once per `selectServer`)
and caches the result in the `myPermissions` Set for the rest of that
session. Every button that depends on a permission
(kick/ban/role-assign/create-role/...) checks this cache before rendering,
but the backend re-checks independently on every request regardless. The
client-side check is only there to avoid showing buttons that would just
403.

## The Roles & Mitglieder modal

Three tabs, opened from the server's `⋯` menu:

- **Rollen**: create/edit/delete roles (name, hex color, permission
  checkboxes). Gated to the owner or `administrator`, regular
  `manage_roles` is *not* enough to edit role definitions, only to assign
  existing roles to members (see below). Read-only role viewing is open to
  any member.
- **Mitglieder**: per-member action buttons: "Rollen" (assign, needs
  `manage_roles`/administrator/owner), "Kick" (`kick_members`), "Bannen"
  (`ban_members`), "<img src="../../../docs/icons/crown.svg" width="14" height="14" alt="crown icon" /> Owner machen" (owner only, see SERVERS.md).
- **Bans**: list + unban, needs `ban_members`.

```mermaid
sequenceDiagram
    participant User
    participant UI as renderer.js
    participant API
    participant Backend as RolesController / ServersController

    User->>UI: Open Rollen tab
    UI->>API: GET /roles?serverId={id}
    API-->>UI: [RoleDto...]
    User->>UI: Select a role
    UI->>API: GET /roles/{id}/permissions
    API-->>UI: [permissionId...]
    User->>UI: Toggle checkboxes, save
    UI->>API: PUT /roles/{id} {name, color, position, isDefault}
    UI->>API: PUT /roles/{id}/permissions {permissionIds}
    Backend-->>UI: 200 (both)
    UI->>UI: reload role list + re-render editor
```

Assigning a role to a member (`PUT /servers/{id}/members/{userId}/roles`,
body: full replacement list of role ids) works the same way. It's a
separate endpoint from role *definitions* on purpose, since assigning is a
lighter-weight permission (`manage_roles`) than defining what a role can do
(owner/administrator only).

## Why `administrator` still isn't "owner"

The user's original request was explicit: an admin role should be able to do
everything the owner can *except* remove the owner's ownership. In practice
this falls out of the model for free, there's no "demote the owner"
endpoint reachable via any permission at all; only the owner can transfer
ownership away from themselves (`PUT /servers/{id}/owner`, gated to
`server.OwnerId == currentUserId`, not to any permission flag). An
`administrator` role can do everything else: manage roles, channels,
members, bans, server settings.
