import { useCallback, useEffect, useRef, useState } from "react";
import { lookupAppUsers } from "../services/contactService";
import { normalizeParticipantPhone } from "../utils/phoneUtils";

/**
 * Tracks which phone numbers are registered on AllSplit.
 * getStatus returns "member", "guest", or "unknown" (not checked or lookup failed).
 */
export function useAppUsers(phones = []) {
  const [statuses, setStatuses] = useState({});
  const checkedRef = useRef(new Set());
  const mountedRef = useRef(true);
  const key = [...new Set(phones.map((phone) => normalizeParticipantPhone(phone)))]
    .filter(Boolean)
    .sort()
    .join(",");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const remember = useCallback((checkedPhones, users) => {
    const next = {};
    checkedPhones.forEach((raw) => {
      const phone = normalizeParticipantPhone(raw);
      if (!phone) {
        return;
      }
      checkedRef.current.add(phone);
      next[phone] = users[phone] || null;
    });
    if (mountedRef.current) {
      setStatuses((prev) => ({ ...prev, ...next }));
    }
  }, []);

  useEffect(() => {
    const pending = key ? key.split(",").filter((p) => !checkedRef.current.has(p)) : [];
    if (!pending.length) {
      return;
    }
    pending.forEach((phone) => checkedRef.current.add(phone));

    lookupAppUsers(pending).then((users) => {
      if (users) {
        remember(pending, users);
      } else {
        pending.forEach((phone) => checkedRef.current.delete(phone));
      }
    });
  }, [key, remember]);

  const getStatus = useCallback(
    (raw) => {
      const phone = normalizeParticipantPhone(raw);
      if (!(phone in statuses)) {
        return "unknown";
      }
      return statuses[phone] ? "member" : "guest";
    },
    [statuses]
  );

  const getAppUser = useCallback(
    (raw) => statuses[normalizeParticipantPhone(raw)] || null,
    [statuses]
  );

  return { getStatus, getAppUser, remember };
}
