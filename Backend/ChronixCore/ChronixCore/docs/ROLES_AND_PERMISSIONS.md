# Roles & Permissions (Backend)

Documents the server permission system: fixed permission flags, custom roles
that hold them, and how effective permissions are computed for a member. Files:
[Model/permissions.cs](../Model/permissions.cs) (the catalog),
[RolesController.cs](../Controllers/RolesController.cs) (role CRUD + per-role
permissions), the assignment/permission endpoints in
[ServersController.cs](../Controllers/ServersController.cs), and the resolution
logic `GetEffectivePermissionIdsAsync` / `HasPermissionAsync` in
[MyDbContext.cs](../Data/MyDbContext.cs).

## The permission flags

Nine string ids, defined once in [Permissions](../Model/permissions.cs) and
stored per-role as `RolePermission` rows:

| id | grants |
|---|---|
| `administrator` | implies every permission below |
| `manage_server` | edit server name/icon/description |
| `manage_roles` | assign roles to members |
| `manage_channels` | create/edit/delete channels |
| `kick_members` | remove a member |
| `ban_members` | ban/unban a member |
| `delete_messages` | delete others' messages / clear a channel |
| `send_messages` | post in text channels |
| `create_invite` | create link/direct invites |

`Permissions.All` is the source of truth; `Permissions.IsValid` and the
`RolesController.PermissionCatalog` (which adds display labels for the client)
must stay in lockstep with it.

## How effective permissions are computed

`GetEffectivePermissionIdsAsync(serverId, userId)` in
[MyDbContext](../Data/MyDbContext.cs) is the single authority; `HasPermissionAsync`
is a thin `Contains` wrapper over it. Every controller guard is
`server.OwnerId == userId || await db.HasPermissionAsync(...)`.

```mermaid
flowchart TD
    A["GetEffectivePermissionIdsAsync(serverId, userId)"] --> B{userId == server.OwnerId?}
    B -- yes --> Z["return Permissions.All (everything)"]
    B -- no --> C{is a ServerMember?}
    C -- no --> Y["return {} (empty)"]
    C -- yes --> D["roleIds = MemberRoles assigned to them\n∪ every role with IsDefault = true"]
    D --> E["permissionIds = RolePermissions for those roles"]
    E --> F{contains 'administrator'?}
    F -- yes --> Z
    F -- no --> G["return that set"]
```

Two implicit grants fall out of this:

- **Owner** always has every permission, with no roles needed.
- **Default roles** (`IsDefault = true`) apply to *all* members with no
  `MemberRole` row — every server gets one ("Mitglied", granting `send_messages`
  + `create_invite`) at creation.
- **`administrator`** collapses to the full set, so an admin-role holder passes
  every individual check.

## Role CRUD ([RolesController](../Controllers/RolesController.cs))

| Method | Route | Guard |
|---|---|---|
| GET | `/api/roles?serverId=` | member |
| GET | `/api/roles/{id}` | member |
| GET | `/api/roles/{id}/permissions` | member |
| GET | `/api/roles/permissions/catalog` | any authed user |
| POST | `/api/roles` | **owner only** |
| PUT / PATCH | `/api/roles/{id}` | **owner only** |
| PUT | `/api/roles/{id}/permissions` | **owner only** |
| DELETE | `/api/roles/{id}` | **owner only** |

Defining what a role *is* (create/edit/delete a role and its permission set) is
**owner-only**, deliberately stricter than the `manage_roles` permission — which
only lets you *assign* existing roles to members (below). Permissions are set as
a full replacement list (`ReplaceRolePermissionsAsync` clears + re-inserts rather
than diffing), and `SetRolePermissions` rejects any id not in the catalog.

```mermaid
sequenceDiagram
    participant Client
    participant Roles as RolesController
    participant DB

    Client->>Roles: POST /roles { serverId, name, color, position, isDefault, permissionIds? }
    Roles->>DB: owner check → insert Role
    Roles->>DB: ReplaceRolePermissionsAsync(role.Id, permissionIds)
    Roles-->>Client: 201 RoleDto
    Client->>Roles: PUT /roles/{id}/permissions { permissionIds }
    Roles->>Roles: reject unknown ids (400)
    Roles->>DB: clear + re-insert RolePermission rows
```

## Assigning roles to members ([ServersController](../Controllers/ServersController.cs))

Separate endpoints, gated by the lighter `manage_roles`:

- `GET /api/servers/{id}/members/{userId}/roles` — the role ids explicitly
  assigned to a member (excludes implicit default roles).
- `PUT /api/servers/{id}/members/{userId}/roles { roleIds }` — replaces a
  member's full assigned set (owner or `manage_roles`). Validates every id
  belongs to this server, and refuses to touch the owner's roles.
- `GET /api/servers/{id}/members/me/permissions` — the caller's effective
  permission set, so the client can show/hide management UI without duplicating
  the logic. The backend re-checks independently on every mutating request
  regardless.

## Why `administrator` still isn't "owner"

An admin role can do everything a permission gates, but ownership itself moves
only through `PUT /api/servers/{id}/owner`, gated on `server.OwnerId == userId` —
**not** on any permission flag. There is no "demote the owner" path reachable by
any permission, so an `administrator` can never remove the owner. See
[SERVERS.md](SERVERS.md#membership-join-leave-kick).

## Self-healing on startup

The catalog once drifted out of sync with the ids `HasPermissionAsync` actually
checks (`manage_messages`/`manage_invites`/a dead `mention_everyone` instead of
`delete_messages`/`create_invite`), so ticking those boxes silently granted
nothing. [Program.cs](../Program.cs) `FixStalePermissionIds` remaps or deletes
those rows once at boot, and `SeedDefaultRoles` back-fills a default role for any
pre-roles server — both idempotent.
