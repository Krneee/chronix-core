namespace ChronixCore.Model;

// Central list of permission flags a Role can hold. RolePermission.PermissionId
// stores one of these strings; keep this list in sync with the Windows app's
// permission checkboxes.
public static class Permissions
{
    public const string SendMessages   = "send_messages";
    public const string DeleteMessages = "delete_messages";
    public const string ManageRoles    = "manage_roles";
    public const string ManageChannels = "manage_channels";
    public const string KickMembers    = "kick_members";
    public const string BanMembers     = "ban_members";
    public const string CreateInvite   = "create_invite";
    public const string ManageServer   = "manage_server";
    public const string Administrator  = "administrator";

    public static readonly IReadOnlyList<string> All =
    [
        SendMessages, DeleteMessages, ManageRoles, ManageChannels,
        KickMembers, BanMembers, CreateInvite, ManageServer, Administrator
    ];

    public static bool IsValid(string permissionId) => All.Contains(permissionId);
}
