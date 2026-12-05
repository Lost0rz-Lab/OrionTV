// Define a simple storage configuration service
export interface StorageConfig {
  storageType: string | undefined;
  scope: string;
  setScope: (scope: string) => void;
  scopedKey: (key: string) => string;
  getStorageType: () => string | undefined;
  setStorageType: (type: string | undefined) => void;
}

// Create a singleton instance
export const storageConfig: StorageConfig = {
  // Default to undefined (will fallback to local storage)
  storageType: undefined,
  scope: "",
  setScope(scope) { this.scope = scope; },
  scopedKey(key) { return this.scope ? key + ":" + encodeURIComponent(this.scope) : key; },

  getStorageType() {
    return this.storageType;
  },

  setStorageType(type: string | undefined) {
    this.storageType = type;
  },
};
