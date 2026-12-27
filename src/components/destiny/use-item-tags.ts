"use client";

import { useEffect, useRef, useState } from "react";
import {
  createTagStorageKey,
  toggleItemTagInMap,
  type ItemTag,
  type ItemTagMap,
  readTagMap,
} from "@/lib/destiny/tags";
import { readLocal } from "@/lib/planner/storage";

export function useItemTags(
  scope: { membershipId: string; membershipType: number } | null | undefined,
) {
  const key = scope ? createTagStorageKey(scope) : null;
  const [tagMap, setTags] = useState<ItemTagMap>({});
  const ref = useRef<ReturnType<typeof readLocal> | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [storageError, setError] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        ref.current = key ? readLocal(localStorage, key) : null;
        setTags(readTagMap(ref.current?.initial ?? null));
        setLoaded(key);
        setError(false);
      } catch {
        setTags({});
        setError(true);
        setLoaded(null);
      }
    }, 0);
    function changed(e: StorageEvent) {
      if (!e.key || e.key === key || e.key === key?.replace(":v1:", ":v2:"))
        setError(true);
    }
    window.addEventListener("storage", changed);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", changed);
    };
  }, [key]);
  const ready = !!key && loaded === key && !storageError;
  function toggleTag(itemId: string, tag: ItemTag) {
    if (!ready || !ref.current) return;
    try {
      const next = toggleItemTagInMap(tagMap, itemId, tag);
      ref.current.save(next);
      setTags(next);
    } catch {
      setError(true);
    }
  }
  return { tagMap, storageError, toggleTag, ready };
}
