"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { fetchUserMe, fetchUserPhotoAsBlob } from "@/lib/api";

export type CurrentUserPortrait = {
  photoUrl: string | null;
  initial: string;
  displayName: string;
};

const EMPTY: CurrentUserPortrait = {
  photoUrl: null,
  initial: "",
  displayName: "",
};

/** Один запрос профиля/фото на сессию — шапка и бейджи «добавлено вами» делят кэш. */
let shared: CurrentUserPortrait | null = null;
let sharedPromise: Promise<CurrentUserPortrait> | null = null;
const listeners = new Set<(value: CurrentUserPortrait) => void>();

function notify(value: CurrentUserPortrait) {
  shared = value;
  listeners.forEach((listener) => listener(value));
}

function firstNameFromSession(
  session: { user?: { name?: string | null } | null } | null | undefined
): string {
  return session?.user?.name?.trim().split(/\s+/)[0] || "";
}

async function loadPortrait(sessionFallbackName: string): Promise<CurrentUserPortrait> {
  const profile = await fetchUserMe();
  const displayName =
    profile.first_name?.trim() ||
    profile.name?.trim().split(/\s+/)[0] ||
    sessionFallbackName ||
    "";
  const initial = displayName.slice(0, 1).toUpperCase();
  let photoUrl: string | null = null;
  if (profile.photo_url) {
    if (profile.photo_url.includes("googleusercontent.com")) {
      photoUrl = profile.photo_url;
    } else {
      photoUrl = await fetchUserPhotoAsBlob();
    }
  }
  return { photoUrl, initial, displayName };
}

export function useCurrentUserPortrait(): CurrentUserPortrait {
  const { data: session } = useSession();
  const sessionName = firstNameFromSession(session);
  const [portrait, setPortrait] = useState<CurrentUserPortrait>(
    () =>
      shared ?? {
        photoUrl: null,
        initial: sessionName.slice(0, 1).toUpperCase(),
        displayName: sessionName,
      }
  );

  useEffect(() => {
    if (!session) {
      setPortrait(EMPTY);
      return;
    }

    let active = true;
    const onUpdate = (value: CurrentUserPortrait) => {
      if (active) setPortrait(value);
    };
    listeners.add(onUpdate);

    if (shared) {
      setPortrait(shared);
    } else if (sharedPromise) {
      void sharedPromise.then(onUpdate);
    } else {
      sharedPromise = loadPortrait(sessionName)
        .then((value) => {
          notify(value);
          return value;
        })
        .catch(() => {
          const fallback: CurrentUserPortrait = {
            photoUrl: null,
            initial: sessionName.slice(0, 1).toUpperCase(),
            displayName: sessionName,
          };
          notify(fallback);
          return fallback;
        })
        .finally(() => {
          sharedPromise = null;
        });
      void sharedPromise.then(onUpdate);
    }

    return () => {
      active = false;
      listeners.delete(onUpdate);
    };
  }, [session, sessionName]);

  return portrait;
}
