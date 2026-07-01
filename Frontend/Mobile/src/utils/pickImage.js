import * as ImagePicker from "expo-image-picker";

// Opens the photo library and resolves a data-URL string ready to send as
// AvatarUrl/IconUrl, or null if the user cancelled or denied permission.
export async function pickImageAsDataUrl() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
        return { error: "Allow photo library access to pick an image." };
    }

    const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
    });
    if (result.canceled) return { dataUrl: null };

    const asset = result.assets[0];
    if (!asset.base64) return { dataUrl: null };

    const mime = asset.mimeType || "image/jpeg";
    return { dataUrl: `data:${mime};base64,${asset.base64}` };
}

// Opens the photo library for a chat attachment (no forced square crop) and
// resolves an object matching the backend's AttachmentInput shape, or null if
// the user cancelled. On permission denial returns { error }.
export async function pickImageAttachment() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
        return { error: "Allow photo library access to attach an image." };
    }

    const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.6,
        base64: true,
    });
    if (result.canceled) return { attachment: null };

    const asset = result.assets[0];
    if (!asset.base64) return { attachment: null };

    const mime = asset.mimeType || "image/jpeg";
    const dataUrl = `data:${mime};base64,${asset.base64}`;
    // fileSize isn't always reported by the picker — fall back to the decoded
    // byte length of the base64 payload so the backend size check stays honest.
    const fileSize = asset.fileSize ?? Math.floor((asset.base64.length * 3) / 4);
    const ext = mime.split("/")[1] || "jpg";

    return {
        attachment: {
            fileName: asset.fileName || `image.${ext}`,
            mimeType: mime,
            fileSize,
            dataUrl,
        },
    };
}
