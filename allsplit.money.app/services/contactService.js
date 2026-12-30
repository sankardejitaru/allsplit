import { apiGet, apiPost } from "./apiClient";
import { normalizeParticipantPhone } from "../utils/phoneUtils";

export const getContact = async (formData) => {
  const data = await apiGet("/get-contacts", formData);
  if (data.success === false && !data.message) {
    return { message: "Failed to fetch contacts", success: false };
  }
  return data;
};

export const addnewcontact = async (formData) => {
  const data = await apiPost("/add-contacts", {
    ...formData,
    phone: normalizeParticipantPhone(formData.phone),
  });
  if (data.success === false && !data.message) {
    return { message: "Failed to add contact", success: false };
  }
  return data;
};

const LOOKUP_BATCH_SIZE = 500;

/**
 * Look up which phones belong to AllSplit users.
 * Returns a map keyed by normalized phone, or null when the lookup failed.
 */
export const lookupAppUsers = async (phones = []) => {
  const unique = [...new Set(phones.map((phone) => normalizeParticipantPhone(phone)))].filter(
    Boolean
  );
  const users = {};

  for (let start = 0; start < unique.length; start += LOOKUP_BATCH_SIZE) {
    const data = await apiPost("/lookup-app-users", {
      phones: unique.slice(start, start + LOOKUP_BATCH_SIZE),
    });
    if (!data.success) {
      return null;
    }
    (data.users || []).forEach((user) => {
      users[normalizeParticipantPhone(user.phone)] = user;
    });
  }

  return users;
};

export const ensureSelfSavedContact = async (phone, firstname = "Self", lastname = "") => {
  const normalized = normalizeParticipantPhone(phone);
  if (!normalized) {
    return { success: false, created: false };
  }

  const data = await apiPost("/ensure-self-contact", {
    phone: normalized,
    firstname,
    lastname,
  });

  if (data.success === false && !data.message) {
    return { message: "Failed to save your contact", success: false, created: false };
  }

  return data;
};

export const createContactInvite = async () => {
  const data = await apiPost("/contact-invite/create", {});
  if (data.success === false && !data.message) {
    return { message: "Failed to create invite", success: false };
  }
  return data;
};

export const acceptContactInvite = async (formData) => {
  const data = await apiPost("/contact-invite/accept", {
    ...formData,
    phone: formData?.phone ? normalizeParticipantPhone(formData.phone) : formData?.phone,
  });
  if (data.success === false && !data.message) {
    return { message: "Failed to join contact", success: false };
  }
  return data;
};
