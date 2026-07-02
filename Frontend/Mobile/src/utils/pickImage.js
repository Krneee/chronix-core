import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library";
import * as FileSystem from "expo-file-system";

function toAsset(result) {
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (!asset.base64) return null;
    return asset;
}

// Square, cropped picture meant for an avatar/server icon — either shot with
// the camera or picked from the library, resolves a data-URL string ready to
// send as AvatarUrl/IconUrl, or null if the user cancelled/denied permission.
export async function captureImageAsDataUrl(source = "library") {
    const isCamera = source === "camera";
    const permission = isCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
        return { error: isCamera ? "Allow camera access to take a photo." : "Allow photo library access to pick an image." };
    }

    const options = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
    };
    const result = isCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    const asset = toAsset(result);
    if (!asset) return { dataUrl: null };

    const mime = asset.mimeType || "image/jpeg";
    return { dataUrl: `data:${mime};base64,${asset.base64}` };
}

// Chat attachment (no forced square crop) — either shot with the camera or
// picked from the library, resolves an object matching the backend's
// AttachmentInput shape, or null if the user cancelled. On permission
// denial returns { error }.
export async function captureImageAttachment(source = "library") {
    const isCamera = source === "camera";
    const permission = isCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
        return { error: isCamera ? "Allow camera access to take a photo." : "Allow photo library access to attach an image." };
    }

    const options = { mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.6, base64: true };
    const result = isCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    const asset = toAsset(result);
    if (!asset) return { attachment: null };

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

// Saves a data-URL image (avatar, server icon, or chat attachment) to the
// device's photo gallery. Returns { error } on permission denial or failure.
export async function downloadDataUrlImage(dataUrl) {
    const permission = await MediaLibrary.requestPermissionsAsync();
    if (!permission.granted) {
        return { error: "Allow photo library access to save images." };
    }

    const match = /^data:(image\/\w+);base64,(.+)$/.exec(dataUrl || "");
    if (!match) return { error: "This image can't be saved." };
    const [, mime, base64] = match;
    const ext = mime.split("/")[1] || "jpg";
    const fileUri = `${FileSystem.cacheDirectory}chronix-${Date.now()}.${ext}`;

    try {
        await FileSystem.writeAsStringAsync(fileUri, base64, { encoding: FileSystem.EncodingType.Base64 });
        await MediaLibrary.saveToLibraryAsync(fileUri);
        return { success: true };
    } catch (err) {
        return { error: err.message || "Could not save image." };
    }
}
