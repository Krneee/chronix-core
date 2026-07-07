// App language — English and German. Static HTML text is translated by walking
// [data-i18n]/[data-i18n-placeholder]/[data-i18n-title] elements; dynamic
// JS-generated text (confirms, toasts, alerts, ...) calls t(key, vars) directly.
//
// Persisted like theme.js: localStorage + a postMessage relay through shell.js
// so every open frame (server view, DMs, settings) updates live.
(function () {
    const STORAGE_KEY = "chronix_language";
    const DEFAULT_LANG = "en";

    const dict = {
        en: {
            "common.cancel": "Cancel",
            "common.save": "Save",
            "common.create": "Create",
            "common.delete": "Delete",
            "common.username": "Username",
            "common.loading": "Loading…",
            "common.color": "Color",
            "common.unknown": "Unknown",

            "search.placeholder": "Search...",

            "nav.settings": "Settings",
            "nav.servers": "Servers",
            "nav.directMessages": "Direct messages",
            "nav.createServer": "Create server",
            "nav.friendRequests": "Friend requests",
            "nav.notifications": "Notifications",

            "server.noneSelected": "No server selected",
            "server.title": "Server",
            "server.about": "About this server",
            "server.members": "Members",
            "server.membersDash": "Members —",
            "server.inviteFriends": "Invite friends to this server",
            "server.editName": "Edit server name",
            "server.rename": "Rename server",
            "server.rolesMembers": "Roles & Members",
            "server.leave": "Leave Server",
            "server.delete": "Delete server",
            "server.createBtn": "+ Create Server",
            "server.imageOptional": "Server image (optional)",
            "server.changeImageOptional": "Change server image (optional)",
            "server.options": "Server options",
            "server.thisServer": "this server",

            "channels.textHeader": "Channels",
            "channels.voiceHeader": "Voice Channels",
            "channels.createText": "Create text channel",
            "channels.createVoice": "Create voice channel",
            "channels.createTitle": "Create channel",
            "channels.rename": "Rename channel",
            "channels.delete": "Delete channel",
            "channels.deleteCurrent": "Delete current channel",

            "voice.connected": "Voice Connected",
            "voice.mute": "Mute",
            "voice.unmute": "Unmute",
            "voice.deafen": "Deafen",
            "voice.disconnect": "Disconnect",
            "voice.inCall": "In call",
            "voice.calling": "Calling…",
            "voice.leaveBtn": "Leave",
            "voice.hangupBtn": "Hang Up",

            "chat.pinnedMessages": "Pinned messages",
            "chat.addReaction": "Add reaction",
            "chat.typingOne": "{name} is typing",
            "chat.typingMany": "{names} are typing",
            "chat.loadFailed": "Could not load messages: {message}",

            "dm.loadFailed": "Could not load conversation: {message}",
            "members.loadFailed": "Could not load members: {message}",
            "action.retry": "Retry",

            "empty.hint": "Select a server from the list on the left, or create a new one to get started.",

            "attach.file": "Attach file",
            "attach.sendGif": "Send GIF",

            "friends.title": "Friends",
            "friends.tabAll": "All",
            "friends.tabPending": "Pending",
            "friends.tabAdd": "Add",
            "friends.sendRequest": "Send request",
            "friends.remove": "Remove friend",
            "friends.block": "Block user",
            "friends.usernamePlaceholder": "e.g. maxmustermann",

            "dm.title": "Direct Messages",
            "dm.showAll": "Show all ›",
            "dm.createGroup": "Create group chat",
            "dm.addMember": "Add member",
            "dm.inviteFriend": "Invite friend",
            "dm.leaveGroup": "Leave group",
            "dm.selectFriends": "Select friends",
            "dm.selectFriendHint": "Select a friend to start chatting.",
            "dm.groupNameOptional": "Group name (optional)",
            "dm.groupPicture": "Group picture",
            "dm.changePicture": "Change picture",
            "error.couldNotUpdateGroup": "Could not update group: {message}",

            "roles.tabRoles": "Roles",
            "roles.tabMembers": "Members",
            "roles.tabBans": "Bans",
            "roles.newRoleBtn": "+ New Role",
            "roles.selectOrCreate": "Select a role or create a new one.",

            "modal.createServer": "Create a server",
            "modal.editServer": "Edit server",

            "profile.setStatus": "Set status",

            "status.online": "Online",
            "status.away": "Away",
            "status.busy": "Busy",
            "status.offline": "Offline",

            "notif.serverMessage": "Server message",
            "notif.directMessage": "Direct message",
            "notif.banned": "Banned from \"{server}\"",
            "notif.kicked": "Kicked from \"{server}\"",
            "notif.nowOwner": "Now owner of \"{server}\"",
            "notif.generic": "Notification",
            "notif.friendRequestText": "sent you a friend request",
            "notif.friendRequestLabel": "Friend Request",
            "notif.serverInviteText": "invited you to \"{server}\"",
            "notif.serverInviteLabel": "Server Invite: {server}",

            "toast.nowOwnerBody": "You are now the owner of this server.",
            "toast.bannedBody": "You have been banned from this server.",
            "toast.kickedBody": "You have been kicked from this server.",
            "toast.mentionedTitle": "{name} mentioned you",

            "perm.sendMessages": "Send Messages",
            "perm.deleteMessages": "Delete Others' Messages",
            "perm.manageRoles": "Change Others' Roles",
            "perm.manageChannels": "Create/Delete Channels",
            "perm.kickMembers": "Kick Members",
            "perm.banMembers": "Ban Members",
            "perm.createInvite": "Invite People",
            "perm.manageServer": "Change Server Settings (Name/Image)",
            "perm.administrator": "Administrator (everything except owner rights)",

            "roles.defaultSuffix": " (Default)",
            "roles.permissions": "Permissions",
            "roles.newRoleName": "New Role",
            "roles.noAssignable": "No assignable roles yet. Create a role first.",
            "roles.noBansPermission": "You don't have permission to view bans.",
            "roles.noBannedUsers": "No banned users.",

            "action.ban": "Ban",
            "action.makeOwner": "Make Owner",
            "action.unban": "Unban",

            "error.nameRequired": "Name cannot be empty.",
            "error.couldNotSave": "Could not save: {message}",
            "error.couldNotDeleteRole": "Could not delete role: {message}",
            "error.couldNotCreateRole": "Could not create role: {message}",
            "error.couldNotSaveRoles": "Could not save roles: {message}",
            "error.couldNotKick": "Could not kick member: {message}",
            "error.couldNotBan": "Could not ban member: {message}",
            "error.couldNotTransferOwnership": "Could not transfer ownership: {message}",
            "error.couldNotUnban": "Could not unban: {message}",
            "error.couldNotLeaveServer": "Could not leave server: {message}",
            "error.reactionFailed": "Reaction failed: {message}",

            "confirm.deleteRole": "Really delete this role?",
            "confirm.kickMember": "Really remove \"{name}\" from the server?",
            "confirm.banMember": "Really ban \"{name}\"? This person won't be able to rejoin the server until unbanned.",
            "confirm.transferOwnership": "Really make \"{name}\" the new owner? You'll lose your owner rights and become a regular member.",
            "confirm.leaveVoice": "You're in a voice channel. Leaving will disconnect you automatically.\nContinue anyway?",
            "confirm.leaveCall": "You're in a call. Leaving will end the call.\nContinue anyway?",

            "server.leaveConfirmOwner": "Leave \"{label}\"? Since you're the owner, ownership will automatically transfer to the longest-standing member.",
            "server.leaveConfirm": "Really leave \"{label}\"?",
            "confirm.deleteServer": "Delete \"{label}\"? This removes all its channels and cannot be undone.",
            "error.couldNotDeleteServer": "Could not delete server: {message}",

            "dm.groupFallback": "Group",
            "dm.memberCount": "{count} Members",
            "dm.noMatchingFriends": "No matching friends found.",
            "dm.createGroupHint": "Select at least one friend.",
            "dm.addMemberHint": "Add to \"{name}\".",
            "dm.inviteFriendToCallTitle": "Invite friend to call",
            "dm.inviteFriendToCallHint": "Creates a group with everyone currently in the call, if needed.",

            "action.invite": "Invite",
            "action.addSubmit": "Add",

            "confirm.removeFriend": "Really remove \"{name}\" from your friends list?",
            "confirm.blockFriend": "Really block \"{name}\"? You will no longer be friends and this person won't be able to send you more requests.",
            "confirm.leaveGroup": "Really leave \"{name}\"? The chat will disappear from your list.",

            "error.couldNotRemoveFriend": "Could not remove friend: {message}",
            "error.couldNotBlockUser": "Could not block user: {message}",
            "error.couldNotLeaveGroup": "Could not leave group: {message}",
            "error.couldNotStartCall": "Could not start call: {message}",
            "error.couldNotAddFriend": "Could not add friend: {message}",
            "error.couldNotCreateGroup": "Could not create group: {message}",
            "error.selectAtLeastOne": "Please select at least one person.",

            "call.incoming": "Incoming Call",
            "call.callerFallback": "Caller",
            "call.wantsToTalk": "wants to talk to you",
            "action.decline": "Decline",
            "action.accept": "Accept",
            "action.close": "Close (ESC)",
            "action.remove": "Remove",

            "error.fileTooLarge": "\"{name}\" is too large (max {max} MB).",
            "error.conversionFailed": "\"{name}\" could not be converted: {message}",
            "error.fileTooLargeAfterConversion": "\"{name}\" is too large after conversion (max {max} MB).",
            "error.fileReadFailed": "Could not read file.",

            "attach.processing": "Processing…",
            "attach.fileFallback": "File",

            "gif.requestFailed": "Giphy request failed ({status})",
            "gif.none": "No GIFs found.",
            "gif.searchPlaceholder": "Search GIFs…",
            "error.generic": "Error: {message}",

            "time.justNow": "just now",
            "time.minutesAgo": "{n} min ago",

            "inbox.empty": "No new notifications",
            "inbox.tapToView": "tap to view →",
            "inbox.clear": "Clear",

            "settings.userSettings": "User Settings",
            "settings.appSettings": "App Settings",
            "settings.myAccount": "My Account",
            "settings.profile": "Profile",
            "settings.appearance": "Appearance",
            "settings.language": "Language",
            "settings.logOut": "Log Out",
            "settings.changePicture": "Change picture",
            "settings.email": "Email",
            "settings.password": "Password",
            "settings.dangerZone": "Danger Zone",
            "settings.disableAccount": "Disable Account",
            "settings.disableAccountHint": "Your account will be temporarily hidden. Log back in anytime to re-enable it.",
            "settings.deleteAccount": "Delete Account",
            "settings.deleteAccountHint": "This action cannot be undone.",
            "settings.displayName": "Display Name",
            "settings.pronouns": "Pronouns",
            "settings.aboutMe": "About Me",
            "settings.aboutMePlaceholder": "Tell us about yourself...",
            "settings.saveChanges": "Save Changes",
            "settings.theme": "Theme",
            "settings.desktopNotifications": "Desktop Notifications",
            "settings.notificationSounds": "Notification Sounds",
            "settings.onlyMentions": "Only notify on mentions",
            "settings.appLanguage": "App Language",

            "action.edit": "Edit",
            "action.change": "Change",
            "action.disable": "Disable",
        },
        de: {
            "common.cancel": "Abbrechen",
            "common.save": "Speichern",
            "common.create": "Erstellen",
            "common.delete": "Löschen",
            "common.username": "Benutzername",
            "common.loading": "Lädt…",
            "common.color": "Farbe",
            "common.unknown": "Unbekannt",

            "search.placeholder": "Suchen...",

            "nav.settings": "Einstellungen",
            "nav.servers": "Server",
            "nav.directMessages": "Direktnachrichten",
            "nav.createServer": "Server erstellen",
            "nav.friendRequests": "Freundschaftsanfragen",
            "nav.notifications": "Benachrichtigungen",

            "server.noneSelected": "Kein Server ausgewählt",
            "server.title": "Server",
            "server.about": "Über diesen Server",
            "server.members": "Mitglieder",
            "server.membersDash": "Mitglieder —",
            "server.inviteFriends": "Freunde zu diesem Server einladen",
            "server.editName": "Servername bearbeiten",
            "server.rename": "Server umbenennen",
            "server.rolesMembers": "Rollen & Mitglieder",
            "server.leave": "Server verlassen",
            "server.delete": "Server löschen",
            "server.createBtn": "+ Server erstellen",
            "server.imageOptional": "Serverbild (optional)",
            "server.changeImageOptional": "Serverbild ändern (optional)",
            "server.options": "Serveroptionen",
            "server.thisServer": "diesen Server",

            "channels.textHeader": "Kanäle",
            "channels.voiceHeader": "Sprachkanäle",
            "channels.createText": "Textkanal erstellen",
            "channels.createVoice": "Sprachkanal erstellen",
            "channels.createTitle": "Kanal erstellen",
            "channels.rename": "Kanal umbenennen",
            "channels.delete": "Kanal löschen",
            "channels.deleteCurrent": "Aktuellen Kanal löschen",

            "voice.connected": "Mit Sprachkanal verbunden",
            "voice.mute": "Stumm",
            "voice.unmute": "Ton an",
            "voice.deafen": "Ton aus",
            "voice.disconnect": "Trennen",
            "voice.inCall": "Im Anruf",
            "voice.calling": "Rufe an…",
            "voice.leaveBtn": "Verlassen",
            "voice.hangupBtn": "Auflegen",

            "chat.pinnedMessages": "Angeheftete Nachrichten",
            "chat.addReaction": "Reaktion hinzufügen",
            "chat.typingOne": "{name} schreibt",
            "chat.typingMany": "{names} schreiben",
            "chat.loadFailed": "Nachrichten konnten nicht geladen werden: {message}",

            "dm.loadFailed": "Unterhaltung konnte nicht geladen werden: {message}",
            "members.loadFailed": "Mitglieder konnten nicht geladen werden: {message}",
            "action.retry": "Wiederholen",

            "empty.hint": "Wähle links einen Server aus der Liste, oder erstelle einen neuen, um loszulegen.",

            "attach.file": "Datei anhängen",
            "attach.sendGif": "GIF senden",

            "friends.title": "Freunde",
            "friends.tabAll": "Alle",
            "friends.tabPending": "Ausstehend",
            "friends.tabAdd": "Hinzufügen",
            "friends.sendRequest": "Anfrage senden",
            "friends.remove": "Freund entfernen",
            "friends.block": "Nutzer blockieren",
            "friends.usernamePlaceholder": "z.B. maxmustermann",

            "dm.title": "Direktnachrichten",
            "dm.showAll": "Alle anzeigen ›",
            "dm.createGroup": "Gruppenchat erstellen",
            "dm.addMember": "Mitglied hinzufügen",
            "dm.inviteFriend": "Freund einladen",
            "dm.leaveGroup": "Gruppe verlassen",
            "dm.selectFriends": "Freunde auswählen",
            "dm.selectFriendHint": "Wähle einen Freund aus, um zu chatten.",
            "dm.groupNameOptional": "Gruppenname (optional)",
            "dm.groupPicture": "Gruppenbild",
            "dm.changePicture": "Bild ändern",
            "error.couldNotUpdateGroup": "Konnte Gruppe nicht aktualisieren: {message}",

            "roles.tabRoles": "Rollen",
            "roles.tabMembers": "Mitglieder",
            "roles.tabBans": "Bans",
            "roles.newRoleBtn": "+ Neue Rolle",
            "roles.selectOrCreate": "Wähle eine Rolle aus oder erstelle eine neue.",

            "modal.createServer": "Server erstellen",
            "modal.editServer": "Server bearbeiten",

            "profile.setStatus": "Status setzen",

            "status.online": "Online",
            "status.away": "Abwesend",
            "status.busy": "Beschäftigt",
            "status.offline": "Offline",

            "notif.serverMessage": "Server-Nachricht",
            "notif.directMessage": "Direktnachricht",
            "notif.banned": "Von \"{server}\" gebannt",
            "notif.kicked": "Von \"{server}\" gekickt",
            "notif.nowOwner": "Jetzt Owner von \"{server}\"",
            "notif.generic": "Benachrichtigung",
            "notif.friendRequestText": "hat dir eine Freundschaftsanfrage gesendet",
            "notif.friendRequestLabel": "Freundschaftsanfrage",
            "notif.serverInviteText": "hat dich zu \"{server}\" eingeladen",
            "notif.serverInviteLabel": "Server-Einladung: {server}",

            "toast.nowOwnerBody": "Du bist jetzt der Owner dieses Servers.",
            "toast.bannedBody": "Du wurdest von diesem Server gebannt.",
            "toast.kickedBody": "Du wurdest von diesem Server gekickt.",
            "toast.mentionedTitle": "{name} hat dich erwähnt",

            "perm.sendMessages": "Nachrichten schreiben",
            "perm.deleteMessages": "Nachrichten von anderen löschen",
            "perm.manageRoles": "Rollen von anderen ändern",
            "perm.manageChannels": "Channels erstellen/löschen",
            "perm.kickMembers": "Mitglieder kicken",
            "perm.banMembers": "Mitglieder bannen",
            "perm.createInvite": "Leute einladen",
            "perm.manageServer": "Server-Einstellungen ändern (Name/Foto)",
            "perm.administrator": "Administrator (alles außer Owner-Rechte entziehen)",

            "roles.defaultSuffix": " (Standard)",
            "roles.permissions": "Berechtigungen",
            "roles.newRoleName": "Neue Rolle",
            "roles.noAssignable": "Keine zuweisbaren Rollen vorhanden. Erstelle zuerst eine Rolle.",
            "roles.noBansPermission": "Du hast keine Berechtigung, Bans zu sehen.",
            "roles.noBannedUsers": "Keine gebannten Nutzer.",

            "action.ban": "Bannen",
            "action.makeOwner": "Owner machen",
            "action.unban": "Entbannen",

            "error.nameRequired": "Name darf nicht leer sein.",
            "error.couldNotSave": "Konnte nicht speichern: {message}",
            "error.couldNotDeleteRole": "Konnte Rolle nicht löschen: {message}",
            "error.couldNotCreateRole": "Konnte Rolle nicht erstellen: {message}",
            "error.couldNotSaveRoles": "Konnte Rollen nicht speichern: {message}",
            "error.couldNotKick": "Konnte Mitglied nicht kicken: {message}",
            "error.couldNotBan": "Konnte Mitglied nicht bannen: {message}",
            "error.couldNotTransferOwnership": "Konnte Owner nicht übertragen: {message}",
            "error.couldNotUnban": "Konnte nicht entbannen: {message}",
            "error.couldNotLeaveServer": "Konnte Server nicht verlassen: {message}",
            "error.reactionFailed": "Reaktion fehlgeschlagen: {message}",

            "confirm.deleteRole": "Diese Rolle wirklich löschen?",
            "confirm.kickMember": "\"{name}\" wirklich vom Server entfernen?",
            "confirm.banMember": "\"{name}\" wirklich bannen? Diese Person kann dem Server nicht mehr beitreten, bis sie entbannt wird.",
            "confirm.transferOwnership": "\"{name}\" wirklich zum neuen Owner machen? Du verlierst danach deine Owner-Rechte und wirst zu einem normalen Mitglied.",
            "confirm.leaveVoice": "Du bist im Voice-Chat. Beim Verlassen wirst du automatisch getrennt.\nTrotzdem fortfahren?",
            "confirm.leaveCall": "Du bist in einem Anruf. Beim Verlassen wird der Anruf beendet.\nTrotzdem fortfahren?",

            "server.leaveConfirmOwner": "\"{label}\" verlassen? Da du der Owner bist, wird die Owner-Rolle automatisch an das dienstälteste Mitglied übergeben.",
            "server.leaveConfirm": "\"{label}\" wirklich verlassen?",
            "confirm.deleteServer": "\"{label}\" wirklich löschen? Dies entfernt alle Kanäle und kann nicht rückgängig gemacht werden.",
            "error.couldNotDeleteServer": "Konnte Server nicht löschen: {message}",

            "dm.groupFallback": "Gruppe",
            "dm.memberCount": "{count} Mitglieder",
            "dm.noMatchingFriends": "Keine passenden Freunde gefunden.",
            "dm.createGroupHint": "Wähle mindestens einen Freund aus.",
            "dm.addMemberHint": "Zu \"{name}\" hinzufügen.",
            "dm.inviteFriendToCallTitle": "Freund zum Anruf einladen",
            "dm.inviteFriendToCallHint": "Erstellt bei Bedarf eine Gruppe mit allen, die gerade im Anruf sind.",

            "action.invite": "Einladen",
            "action.addSubmit": "Hinzufügen",

            "confirm.removeFriend": "\"{name}\" wirklich aus der Freundesliste entfernen?",
            "confirm.blockFriend": "\"{name}\" wirklich blockieren? Ihr seid danach keine Freunde mehr und die Person kann dir keine Anfragen mehr senden.",
            "confirm.leaveGroup": "\"{name}\" wirklich verlassen? Der Chat verschwindet dann aus deiner Liste.",

            "error.couldNotRemoveFriend": "Konnte Freund nicht entfernen: {message}",
            "error.couldNotBlockUser": "Konnte Nutzer nicht blockieren: {message}",
            "error.couldNotLeaveGroup": "Konnte Gruppe nicht verlassen: {message}",
            "error.couldNotStartCall": "Anruf konnte nicht gestartet werden: {message}",
            "error.couldNotAddFriend": "Konnte Freund nicht hinzufügen: {message}",
            "error.couldNotCreateGroup": "Konnte Gruppe nicht erstellen: {message}",
            "error.selectAtLeastOne": "Bitte mindestens eine Person auswählen.",

            "call.incoming": "Eingehender Anruf",
            "call.callerFallback": "Anrufer",
            "call.wantsToTalk": "möchte mit dir sprechen",
            "action.decline": "Ablehnen",
            "action.accept": "Annehmen",
            "action.close": "Schließen (ESC)",
            "action.remove": "Entfernen",

            "error.fileTooLarge": "\"{name}\" ist zu groß (max {max} MB).",
            "error.conversionFailed": "\"{name}\" konnte nicht konvertiert werden: {message}",
            "error.fileTooLargeAfterConversion": "\"{name}\" ist nach der Konvertierung zu groß (max {max} MB).",
            "error.fileReadFailed": "Datei konnte nicht gelesen werden.",

            "attach.processing": "Wird verarbeitet…",
            "attach.fileFallback": "Datei",

            "gif.requestFailed": "Giphy-Anfrage fehlgeschlagen ({status})",
            "gif.none": "Keine GIFs gefunden.",
            "gif.searchPlaceholder": "GIFs durchsuchen…",
            "error.generic": "Fehler: {message}",

            "time.justNow": "gerade eben",
            "time.minutesAgo": "vor {n} Min.",

            "inbox.empty": "Keine neuen Benachrichtigungen",
            "inbox.tapToView": "tippe zum ansehen →",
            "inbox.clear": "Leeren",

            "settings.userSettings": "Benutzereinstellungen",
            "settings.appSettings": "App-Einstellungen",
            "settings.myAccount": "Mein Konto",
            "settings.profile": "Profil",
            "settings.appearance": "Erscheinungsbild",
            "settings.language": "Sprache",
            "settings.logOut": "Abmelden",
            "settings.changePicture": "Bild ändern",
            "settings.email": "E-Mail",
            "settings.password": "Passwort",
            "settings.dangerZone": "Gefahrenzone",
            "settings.disableAccount": "Konto deaktivieren",
            "settings.disableAccountHint": "Dein Konto wird vorübergehend ausgeblendet. Melde dich jederzeit wieder an, um es zu reaktivieren.",
            "settings.deleteAccount": "Konto löschen",
            "settings.deleteAccountHint": "Diese Aktion kann nicht rückgängig gemacht werden.",
            "settings.displayName": "Anzeigename",
            "settings.pronouns": "Pronomen",
            "settings.aboutMe": "Über mich",
            "settings.aboutMePlaceholder": "Erzähl uns etwas über dich...",
            "settings.saveChanges": "Änderungen speichern",
            "settings.theme": "Theme",
            "settings.desktopNotifications": "Desktop-Benachrichtigungen",
            "settings.notificationSounds": "Benachrichtigungstöne",
            "settings.onlyMentions": "Nur bei Erwähnungen benachrichtigen",
            "settings.appLanguage": "App-Sprache",

            "action.edit": "Bearbeiten",
            "action.change": "Ändern",
            "action.disable": "Deaktivieren",
        },
    };

    const LANGS = Object.keys(dict);

    function get() {
        const stored = localStorage.getItem(STORAGE_KEY);
        return dict[stored] ? stored : DEFAULT_LANG;
    }

    function t(key, vars) {
        const lang = get();
        let str = (dict[lang] && dict[lang][key]) || (dict[DEFAULT_LANG] && dict[DEFAULT_LANG][key]) || key;
        if (vars) {
            Object.keys(vars).forEach((k) => {
                str = str.split(`{${k}}`).join(vars[k]);
            });
        }
        return str;
    }

    // True if `text` is exactly what some language's dictionary has for `key` —
    // used to tell "still showing the translatable default" apart from "JS has
    // since overwritten this with real data (a server name, a username, ...)".
    function isTranslatedValue(key, text) {
        return LANGS.some((lang) => dict[lang][key] === text);
    }

    function applyStatic(root) {
        root = root || document;
        root.querySelectorAll("[data-i18n]").forEach((el) => {
            const key = el.dataset.i18n;
            if (el.children.length === 0 && el.textContent.trim() !== "" && !isTranslatedValue(key, el.textContent)) {
                return; // dynamically overwritten with real data — don't clobber it
            }
            el.textContent = t(key);
        });
        root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
            const key = el.dataset.i18nPlaceholder;
            if (el.placeholder && !isTranslatedValue(key, el.placeholder)) return;
            el.placeholder = t(key);
        });
        root.querySelectorAll("[data-i18n-title]").forEach((el) => {
            const key = el.dataset.i18nTitle;
            if (el.title && !isTranslatedValue(key, el.title)) return;
            el.title = t(key);
        });
    }

    function set(lang) {
        if (!dict[lang]) return;
        localStorage.setItem(STORAGE_KEY, lang);
        applyStatic();
        if (window.parent !== window) {
            window.parent.postMessage({ type: "language-changed", lang }, "*");
        }
    }

    window.addEventListener("message", (e) => {
        if (e.data && e.data.type === "language-changed" && dict[e.data.lang]) {
            applyStatic();
        }
    });

    function ready(fn) {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
        else fn();
    }
    ready(() => applyStatic());

    window.ChronixI18n = { get, set, t, applyStatic, LANGS, DEFAULT_LANG };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { get, set, t, applyStatic, isTranslatedValue, LANGS, DEFAULT_LANG };
    }
})();
