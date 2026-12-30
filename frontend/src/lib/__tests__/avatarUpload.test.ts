import {
  buildAvatarFormData,
  decodeBase64ToUint8Array,
  getUserInitials,
  resolveAvatarMimeAndFilename,
  type AvatarFormDataPart,
} from '../avatarUpload';

describe('avatarUpload helpers', () => {
  it('decodes base64 PNG magic bytes and strips data URI prefix and whitespace', () => {
    const base64 = 'data:image/png;base64,iVBORw0K\nGgo=';
    const bytes = decodeBase64ToUint8Array(base64);
    expect(Array.from(bytes)).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
  });

  it('decodes empty string to empty Uint8Array and rejects invalid base64', () => {
    expect(decodeBase64ToUint8Array('   ')).toHaveLength(0);
    expect(() => decodeBase64ToUint8Array('not-base64!')).toThrow(
      'Invalid base64 image data.',
    );
  });

  it('resolves avatar mime type and fallback filename', () => {
    expect(resolveAvatarMimeAndFilename('image/png', null)).toEqual({
      mimeType: 'image/png',
      name: 'avatar.png',
    });
    expect(resolveAvatarMimeAndFilename('image/webp', 'photo.webp')).toEqual({
      mimeType: 'image/webp',
      name: 'photo.webp',
    });
    expect(resolveAvatarMimeAndFilename(undefined, undefined)).toEqual({
      mimeType: 'image/jpeg',
      name: 'avatar.jpg',
    });
  });

  it('builds FormData with an Expo-compatible bytes() avatar part', async () => {
    const appendSpy = jest
      .spyOn(FormData.prototype, 'append')
      .mockImplementation(() => {});
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    try {
      const formData = buildAvatarFormData({
        bytes: jpegBytes,
        mimeType: 'image/jpeg',
        fileName: 'selfie.jpg',
      });

      expect(formData).toBeInstanceOf(FormData);
      expect(appendSpy).toHaveBeenCalledTimes(1);
      const [fieldName, part] = appendSpy.mock.calls[0] as unknown as [
        string,
        AvatarFormDataPart,
      ];
      expect(fieldName).toBe('avatar');
      expect(part.name).toBe('selfie.jpg');
      expect(part.type).toBe('image/jpeg');
      expect(await part.bytes()).toEqual(jpegBytes);
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('throws when building FormData with empty bytes', () => {
    expect(() =>
      buildAvatarFormData({ bytes: new Uint8Array(0), mimeType: 'image/jpeg' }),
    ).toThrow('Selected image is empty.');
  });

  it('computes clean uppercase initials for user avatars', () => {
    expect(getUserInitials('Ada Wave2')).toBe('AW');
    expect(getUserInitials('John Michael Johnson')).toBe('JJ');
    expect(getUserInitials('Kelue')).toBe('KE');
    expect(getUserInitials('A')).toBe('A');
    expect(getUserInitials('   ')).toBe('G');
    expect(getUserInitials(null)).toBe('G');
  });
});
