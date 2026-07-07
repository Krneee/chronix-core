# Roles & Permissions (Mobile)

Documents the server role system: custom roles with a name/color and a set of
permission flags, assignable to members. Files:
[RolesScreen.js](../src/screens/RolesScreen.js) (create/edit/delete role
definitions — owner-only), [ServerDetailScreen.js](../src/screens/ServerDetailScreen.js)
(the per-member action sheet and the permission checks that gate every button),
API wrapper [roles.js](../src/api/roles.js).

See also: [SERVERS.md](SERVERS.md) for what each permission gates.

## The permission model

Nine fixed permission ids, each a plain string stored per-role. The mobile app
keeps the catalog (id + display copy) client-side in
[roles.js](../src/api/roles.js) `PERMISSION_CATALOG`, because there's no backend
"list all permissions" endpoint — it mirrors the backend's `Permissions.All` and
must be kept in sync with it by hand.

| id | grants |
|---|---|
| `administrator` | implies every permission below |
| `manage_server` | edit server name/icon/description |
| `manage_roles` | create/edit/delete roles |
| `manage_channels` | create/edit/delete text channels |
| `kick_members` | remove a member |
| `ban_members` | ban/unban a member |
| `delete_messages` | delete others' messages |
| `send_messages` | post in text channels |
| `create_invite` | create invites |

The **owner** always has every permission implicitly (`server.ownerId === user.id`).
Everyone else's effective permissions are fetched once per server open and cached:

```mermaid
flowchart LR
    A[open ServerDetailScreen] --> B["serversApi.myPermissions(serverId)\n→ GET /servers/id/members/me/permissions"]
    B --> C["myPermissions[] state"]
    C --> D["isOwner || myPermissions.includes(perm)\n|| myPermissions.includes('administrator')"]
    D --> E[gates each button: kick/ban/roles/channels/...]
```

The client never computes permissions itself — it asks the backend and caches
the result in the `myPermissions` array. Every gated control checks that cache
before rendering (e.g. `canKick = isOwner || includes("kick_members") ||
includes("administrator")`), but the backend re-checks on every request
regardless; the client check only avoids showing buttons that would 403.

## Editing role definitions (RolesScreen)

Reached from the owner's server settings (`navigate("Roles", { serverId })`).
Each role has a name, a hex color, a position, and an `isDefault` flag (default
roles apply to all members automatically). Permissions are a **separate** call
from the role itself — the backend ignores permissions passed to `create`, so
they're always set in a second request:

```mermaid
sequenceDiagram
    participant User
    participant UI as RolesScreen
    participant API as rolesApi
    participant Backend as RolesController

    User->>UI: open the roles list
    UI->>API: GET /roles?serverId={id}
    API-->>UI: [RoleDto...]
    User->>UI: edit a role → its permission checkboxes
    UI->>API: GET /roles/{id}/permissions
    API-->>UI: [permissionId...]
    User->>UI: toggle + save
    alt editing
        UI->>API: PUT /roles/{id} { name, color, position, isDefault }
        UI->>API: PUT /roles/{id}/permissions { permissionIds }
    else creating
        UI->>API: POST /roles { serverId, name, color, position, isDefault }
        UI->>API: PUT /roles/{created.id}/permissions { permissionIds }
    end
    Backend-->>UI: 200
    UI->>UI: reload role list
```

## Assigning roles & member actions (ServerDetailScreen)

Tapping a member opens an action sheet whose options are filtered by the caller's
permissions and never apply to the owner:

```mermaid
flowchart TD
    A[tap a member] --> B{member is the owner, or I have no kick/ban perm?}
    B -- yes --> X[no actions]
    B -- no --> C[build sheet]
    C --> D{isOwner?}
    D -- yes --> E["👑 Make owner (PUT /servers/id/owner)"]
    C --> F{canKick?}
    F -- yes --> G["Kick (DELETE /servers/id/members/userId)"]
    C --> H{canBan?}
    H -- yes --> I["Ban (POST /servers/id/bans/userId)"]
```

Assigning roles to a member is a separate endpoint that replaces their whole
assigned set at once: `PUT /servers/{id}/members/{userId}/roles { roleIds }`
(`serversApi.setMemberRoles`). It's split from role *definitions* on purpose —
assigning is the lighter `manage_roles` permission, while defining what a role
can do is owner-only in practice.

## Why `administrator` still isn't "owner"

Only the owner can transfer ownership away from themselves (`PUT /servers/{id}/owner`,
gated to `server.ownerId === user.id`, not to any permission flag). There is no
"demote the owner" path reachable by any permission — so an `administrator` can
manage roles, channels, members, and bans, but can never remove the owner. See
[SERVERS.md](SERVERS.md#joining--leaving).
