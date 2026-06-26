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
