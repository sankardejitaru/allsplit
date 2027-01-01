import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  PermissionsAndroid,
  Platform,
  Modal,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Contacts from "react-native-contacts";
import Ionicons from "react-native-vector-icons/Ionicons";
import { getContact, addnewcontact, lookupAppUsers } from "../../services/contactService";
import { sendAppInvite } from "../../services/notificationService";
import { useAppUsers } from "../../hooks/useAppUsers";
import { showToast } from "../../utils/toastService";
import { createSelectPeopleStyles } from "../../styles";
import { useThemedStyles } from "../../hooks/useThemedStyles";
import { useThemedStatusBar } from "../../hooks/useThemedStatusBar";
import { useAppTheme } from "../../context/ThemeContext";
import { useHardwareBack } from "../../hooks/useHardwareBack";
import { goBackOrNavigate } from "../../utils/navigationHelpers";
import {
  formatPhoneDisplay,
  getContactInitials,
  normalizeDbContact,
  normalizeDeviceContact,
  normalizePerson,
  normalizeParticipantPhone,
  matchesContactSearch,
  filterDeviceContactsExcludingSaved,
} from "../../utils/phoneUtils";
import {
  ensureSelfInPeople,
  getSelfSplitPerson,
  phonesMatch,
} from "../../utils/userIdentity";
import { ensureSelfSavedContact } from "../../services/contactService";

const TABS = [
  { id: "saved", label: "Saved" },
  { id: "device", label: "Device" },
];

export default function SelectPeopleScreen({ navigation, route }) {
  const styles = useThemedStyles(createSelectPeopleStyles);
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  useThemedStatusBar();
  const [activeTab, setActiveTab] = useState("saved");
  const [savedContacts, setSavedContacts] = useState([]);
  const [deviceContacts, setDeviceContacts] = useState([]);
  const [deviceLoaded, setDeviceLoaded] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [loadingDevice, setLoadingDevice] = useState(false);
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [phone, setPhone] = useState("");
  const [lookup, setLookup] = useState({ phone: "", status: "idle" });
  const [savingContact, setSavingContact] = useState(false);
  const [formError, setFormError] = useState("");
  const [selectedPeople, setSelectedPeople] = useState(
    (route.params?.selectedPeople || []).map(normalizePerson).filter((p) => p.phone)
  );
  const [splitName] = useState(route.params?.split_name || "");
  const [items] = useState(route.params?.Items || []);
  const [billCharges] = useState(route.params?.billCharges || null);
  const [selfPerson, setSelfPerson] = useState(null);
  const {
    getStatus: getAppStatus,
    getAppUser,
    remember: rememberAppUsers,
  } = useAppUsers([
    ...savedContacts.map((entry) => entry.phone),
    ...deviceContacts.map((entry) => entry.phone),
  ]);
  const editMode = route.params?.mode === "edit";
  const editBillId = route.params?.billId;
  const editBill = route.params?.editBill;
  const returnScreen = route.params?.returnScreen;

  const detailsParams = useCallback(
    (peopleList) => ({
      selectedPeople: peopleList,
      Items: items,
      split_name: splitName,
      ...(billCharges ? { billCharges } : {}),
      ...(editMode
        ? {
            mode: "edit",
            billId: editBillId,
            editBill,
            returnScreen,
          }
        : {}),
    }),
    [items, splitName, billCharges, editMode, editBillId, editBill, returnScreen]
  );

  useEffect(() => {
    loadSavedContacts();
    loadDeviceContacts();
  }, []);

  useEffect(() => {
    let cancelled = false;

    const seedSelf = async () => {
      const self = await getSelfSplitPerson();
      if (cancelled || !self) {
        return;
      }

      setSelfPerson(self);
      setSelectedPeople((prev) => ensureSelfInPeople(prev, self));

      try {
        await ensureSelfSavedContact(self.phone, self.firstname, self.lastname);
        await loadSavedContacts();
      } catch (error) {
        console.log("Ensure self contact error:", error);
      }
    };

    seedSelf();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const scanned = route.params?.scannedPerson;
    if (!scanned) {
      return;
    }

    const normalized = normalizePerson(scanned);
    if (normalized?.phone) {
      setSelectedPeople((prev) =>
        prev.some(
          (entry) =>
            entry.id === normalized.id || entry.phone === normalized.phone
        )
          ? prev
          : [...prev, normalized]
      );
      setSavedContacts((prev) => {
        if (prev.some((entry) => String(entry._id) === String(normalized.id))) {
          return prev;
        }
        return [
          {
            _id: normalized.id,
            firstname: normalized.firstname,
            lastname: normalized.lastname,
            phone: normalized.phone,
          },
          ...prev,
        ];
      });
      setActiveTab("saved");
      showToast("info", "Contact added", normalized.name);
    }

    navigation.setParams({ scannedPerson: undefined });
  }, [route.params?.scannedPerson, navigation]);

  // Check whether a typed number already belongs to an AllSplit user.
  const typedPhone = normalizeParticipantPhone(phone);
  useEffect(() => {
    if (!showAddModal || !typedPhone) {
      setLookup({ phone: "", status: "idle" });
      return undefined;
    }

    let cancelled = false;
    setLookup({ phone: typedPhone, status: "checking" });
    const timer = setTimeout(async () => {
      const users = await lookupAppUsers([typedPhone]);
      if (cancelled) {
        return;
      }
      if (!users) {
        setLookup({ phone: typedPhone, status: "idle" });
        return;
      }
      rememberAppUsers([typedPhone], users);
      const user = users[typedPhone];
      setLookup({ phone: typedPhone, status: user ? "member" : "guest" });
      if (user?.firstname) {
        setFirstname(user.firstname);
        setLastname(user.lastname || "");
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showAddModal, typedPhone, rememberAppUsers]);

  const requestContactsPermission = async () => {
    if (Platform.OS === "android") {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
        {
          title: "Contacts permission",
          message: "AllSplit needs access to your contacts to add people to a split.",
          buttonPositive: "Allow",
          buttonNegative: "Cancel",
        }
      );
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        return false;
      }
    }

    const permission = await Contacts.checkPermission();
    if (permission === "authorized") {
      return true;
    }

    const requested = await Contacts.requestPermission();
    return requested === "authorized";
  };

  const loadSavedContacts = async () => {
    try {
      setLoadingSaved(true);
      const response = await getContact();
      const list = (response.contacts || []).filter((entry) => entry.phone);
      setSavedContacts(list);
    } catch (error) {
      console.error("Saved contacts error:", error);
    } finally {
      setLoadingSaved(false);
    }
  };

  const loadDeviceContacts = async (force = false) => {
    if (deviceLoaded && !force) {
      return;
    }

    try {
      setLoadingDevice(true);

      const hasPermission = await requestContactsPermission();
      if (!hasPermission) {
        showToast("danger", "Permission needed", "Allow contacts access to import from device");
        return;
      }

      const contacts = await Contacts.getAll();
      const withPhone = contacts
        .filter((contact) => contact.phoneNumbers?.length > 0)
        .map((contact) => normalizeDeviceContact(contact))
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name));

      setDeviceContacts(withPhone);
      setDeviceLoaded(true);
    } catch (error) {
      console.error("Device contacts error:", error);
      showToast("danger", "Could not load contacts", "Try again or use saved contacts");
    } finally {
      setLoadingDevice(false);
    }
  };

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    setSearch("");
    if (tabId === "device" && !deviceLoaded) {
      loadDeviceContacts();
    }
  };

  const displayedPeople = useMemo(() => {
    const source =
      activeTab === "device"
        ? filterDeviceContactsExcludingSaved(deviceContacts, savedContacts)
        : savedContacts.map(normalizeDbContact).filter(Boolean);

    return source
      .map((person) => {
        // New accounts are saved with the placeholder name "Me User".
        const appUser = getAppUser(person.phone);
        if (person.source === "saved" && person.firstname === "Me" && person.lastname === "User") {
          const first = appUser?.firstname || "AllSplit user";
          const last = appUser?.lastname || "";
          return {
            ...person,
            firstname: first,
            lastname: last,
            name: `${first} ${last}`.trim() || formatPhoneDisplay(person.phone),
          };
        }
        return person;
      })
      .filter((person) => matchesContactSearch(person, search));
  }, [activeTab, deviceContacts, savedContacts, search, getAppUser]);

  const togglePerson = (person) => {
    const normalized = normalizePerson(person);
    if (!normalized.phone) {
      return;
    }

    if (selfPerson && phonesMatch(normalized.phone, selfPerson.phone)) {
      showToast("info", "You stay on the bill", "Your contact is included by default");
      return;
    }

    setSelectedPeople((prev) =>
      prev.some(
        (entry) =>
          entry.id === normalized.id || phonesMatch(entry.phone, normalized.phone)
      )
        ? prev.filter(
            (entry) =>
              entry.id !== normalized.id &&
              !phonesMatch(entry.phone, normalized.phone)
          )
        : [...prev, normalized]
    );
  };

  const closeAddModal = () => {
    setFirstname("");
    setLastname("");
    setPhone("");
    setShowAddModal(false);
  };

  const openAddModal = (prefillPhone = "") => {
    setPhone(prefillPhone);
    setFormError("");
    setShowAddModal(true);
  };

  const handleAddContact = async (withInvite = false) => {
    if (savingContact) {
      return;
    }
    if (!typedPhone) {
      setFormError("Enter a valid 10-digit phone number.");
      return;
    }
    if (selfPerson && phonesMatch(typedPhone, selfPerson.phone)) {
      setFormError("That's your number. You're already on the bill.");
      return;
    }
    if (!firstname.trim()) {
      setFormError("Enter a first name.");
      return;
    }
    setFormError("");

    const payload = {
      firstname: firstname.trim(),
      lastname: lastname.trim(),
      phone: typedPhone,
    };

    try {
      setSavingContact(true);
      const response = await addnewcontact(payload);
      if (!response.success) {
        setFormError(response.message || "Could not add this person. Try again.");
        return;
      }

      const contacts = (response.contacts || []).filter((entry) => entry.phone);
      const saved = response.contact || contacts.find((entry) => phonesMatch(entry.phone, typedPhone));
      const person = saved ? normalizeDbContact(saved) : null;
      if (person) {
        setSelectedPeople((prev) =>
          prev.some((entry) => phonesMatch(entry.phone, person.phone)) ? prev : [...prev, person]
        );
      }

      showToast("info", "Person added", `${payload.firstname} is on this bill`);
      closeAddModal();
      setSavedContacts(contacts);
      setActiveTab("saved");
      setSearch("");

      if (withInvite) {
        await sendAppInvite({ person: payload, splitName });
      }
    } catch (error) {
      console.error("Add contact error:", error);
    } finally {
      setSavingContact(false);
    }
  };

  const handleBack = useCallback(() => {
    goBackOrNavigate(navigation, {
      screen: "Details",
      params: detailsParams(ensureSelfInPeople(selectedPeople, selfPerson)),
    });
  }, [navigation, selectedPeople, selfPerson, detailsParams]);

  useHardwareBack(
    useCallback(() => {
      if (showAddModal) {
        setShowAddModal(false);
        return true;
      }
      handleBack();
      return true;
    }, [showAddModal, handleBack])
  );

  const handleDone = () => {
    const withSelf = ensureSelfInPeople(
      selectedPeople.map(normalizePerson).filter((p) => p.phone),
      selfPerson
    );

    if (withSelf.length === 0) {
      showToast("danger", "Select people", "Choose at least one person for this split");
      return;
    }

    navigation.navigate("Details", detailsParams(withSelf));
  };

  const renderPerson = ({ item }) => {
    const isSelf = selfPerson && phonesMatch(item.phone, selfPerson.phone);
    const isSelected =
      isSelf ||
      selectedPeople.some(
        (entry) =>
          entry.id === item.id || phonesMatch(entry.phone, item.phone)
      );
    const appStatus = isSelf ? "unknown" : getAppStatus(item.phone);

    return (
      <TouchableOpacity
        style={[styles.row, isSelected && styles.rowSelected]}
        onPress={() => togglePerson(item)}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{getContactInitials(item)}</Text>
        </View>

        <View style={styles.personInfo}>
          <Text style={styles.name}>
            {isSelf ? `${item.name} (You)` : item.name}
          </Text>
          <Text style={styles.phone}>{formatPhoneDisplay(item.phone)}</Text>
          {appStatus === "member" ? <Text style={styles.memberTag}>On AllSplit</Text> : null}
          {appStatus === "guest" ? <Text style={styles.phone}>Not on AllSplit</Text> : null}
        </View>

        {appStatus === "guest" ? (
          <TouchableOpacity
            style={styles.inviteBtn}
            onPress={() => sendAppInvite({ person: item, splitName: isSelected ? splitName : "" })}
            accessibilityLabel={`Invite ${item.name} to AllSplit`}
          >
            <Text style={styles.inviteText}>Invite</Text>
          </TouchableOpacity>
        ) : null}

        <Ionicons
          name={isSelected ? "checkmark-circle" : "ellipse-outline"}
          size={22}
          color={isSelected ? colors.primary : colors.border}
        />
      </TouchableOpacity>
    );
  };

  const isLoading = activeTab === "saved" ? loadingSaved : loadingDevice;

  return (
    <View style={styles.safeArea}>
      <View style={[styles.statusBarFill, { height: insets.top }]} />
      <View style={[styles.content, { paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Choose people</Text>
          <Text style={styles.subtitle}>{selectedPeople.length} selected</Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() =>
            navigation.navigate("ScanContact", {
              returnTo: "People",
              returnParams: {
                selectedPeople,
                Items: items,
                split_name: splitName,
                ...(billCharges ? { billCharges } : {}),
                ...(editMode
                  ? {
                      mode: "edit",
                      billId: editBillId,
                      editBill,
                      returnScreen,
                    }
                  : {}),
              },
            })
          }
        >
          <Ionicons name="qr-code-outline" size={20} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.addBtn, styles.addBtnSpacer]}
          onPress={() => openAddModal()}
          accessibilityLabel="Add person by phone number"
        >
          <Ionicons name="person-add-outline" size={20} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={styles.tabRow}>
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => handleTabChange(tab.id)}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder={activeTab === "device" ? "Search device contacts" : "Search saved contacts"}
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color={colors.primary} style={styles.loader} />
      ) : (
        <FlatList
          style={styles.list}
          data={displayedPeople}
          keyExtractor={(item) => item.id}
          renderItem={renderPerson}
          extraData={{ search, selectedPeople, getAppStatus }}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <TouchableOpacity
              style={styles.addPersonRow}
              onPress={() => openAddModal(normalizeParticipantPhone(search) ? search : "")}
            >
              <Ionicons name="person-add-outline" size={18} color={colors.primary} />
              <Text style={styles.addPersonText}>Add someone by phone number</Text>
            </TouchableOpacity>
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {activeTab === "device"
                ? "No device contacts found. Try saved contacts or add manually."
                : "No saved contacts found. Add someone by phone number."}
            </Text>
          }
        />
      )}

      <View style={styles.footer}>
        <TouchableOpacity style={styles.footerBackBtn} onPress={handleBack}>
          <Ionicons name="arrow-back" size={20} color={colors.primary} />
          <Text style={styles.footerBackText}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.doneBtn} onPress={handleDone}>
          <Text style={styles.doneText}>Continue</Text>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </TouchableOpacity>
      </View>
      </View>

      <Modal
        transparent
        visible={showAddModal}
        animationType="slide"
        onRequestClose={() => setShowAddModal(false)}
      >
        <View style={styles.modalOverlay}>
          <SafeAreaView edges={["bottom"]} style={styles.modalSafeArea}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add person</Text>

            <TextInput
              style={styles.modalInput}
              value={phone}
              placeholder="Phone number"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              onChangeText={(value) => {
                const autofilled = getAppUser(typedPhone);
                if (
                  autofilled?.firstname &&
                  firstname === autofilled.firstname &&
                  normalizeParticipantPhone(value) !== typedPhone
                ) {
                  setFirstname("");
                  setLastname("");
                }
                setPhone(value);
              }}
            />
            {lookup.status === "checking" ? (
              <Text style={styles.lookupHint}>Checking AllSplit…</Text>
            ) : null}
            {lookup.status === "member" ? (
              <Text style={[styles.lookupHint, styles.memberTag]}>This person is on AllSplit.</Text>
            ) : null}
            {lookup.status === "guest" ? (
              <Text style={styles.lookupHint}>
                Not on AllSplit yet. You can still add them and send an invite.
              </Text>
            ) : null}
            <TextInput
              style={styles.modalInput}
              value={firstname}
              placeholder="First name"
              placeholderTextColor={colors.textMuted}
              onChangeText={setFirstname}
            />
            <TextInput
              style={styles.modalInput}
              value={lastname}
              placeholder="Last name (optional)"
              placeholderTextColor={colors.textMuted}
              onChangeText={setLastname}
            />
            {formError ? <Text style={styles.formError}>{formError}</Text> : null}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={closeAddModal}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              {lookup.status === "guest" ? (
                <TouchableOpacity
                  style={styles.modalSecondary}
                  onPress={() => handleAddContact(true)}
                  disabled={savingContact}
                >
                  <Text style={styles.inviteText}>Add & invite</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.modalSave}
                onPress={() => handleAddContact(false)}
                disabled={savingContact}
              >
                <Text style={styles.modalSaveText}>{savingContact ? "Adding…" : "Add"}</Text>
              </TouchableOpacity>
            </View>
          </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}
