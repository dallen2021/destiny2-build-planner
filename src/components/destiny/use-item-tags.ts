"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  createTagStorageKey,
  parseStoredTagMap,
  toggleItemTagInMap,
  type ItemTag,
  type ItemTagMap,
} from "@/lib/destiny/tags";

export function useItemTags(
  scope:
    | {
        membershipId: string;
        membershipType: number;
      }
    | null
    | undefined,
) {
  const storageKey = useMemo(
    () => (scope ? createTagStorageKey(scope) : null),
    [scope],
  );
  const [tagMap, setTagMap] = useState<ItemTagMap>({});
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [storageError, setError] = useState(false);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (!storageKey) {
        setTagMap({});
        setLoadedKey(null);
        return;
      }

      try {
        setTagMap(parseStoredTagMap(window.localStorage.getItem(storageKey)));
        setLoadedKey(storageKey);
        setError(false);
      } catch {
        setTagMap({});
        setError(true);
      }
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey) {
      return;
    }
    if (loadedKey !== storageKey) {
      return;
    }

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(tagMap));
    } catch {
      queueMicrotask(() => setError(true));
    }
  }, [loadedKey, storageKey, tagMap]);

  const toggleTag = useCallback((itemId: string, tag: ItemTag) => {
    setTagMap((currentMap) => toggleItemTagInMap(currentMap, itemId, tag));
  }, []);

  return {
    tagMap,
    storageError,
    toggleTag,
  };
}
