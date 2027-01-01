import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  FlatList,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from 'react-native-vector-icons';
import { MyOweAdd, updateSplit } from "../../services/splitService";
import { notifySplitParticipants, sendAppInvite } from "../../services/notificationService";
import { useAppUsers } from "../../hooks/useAppUsers";
import {
  chargesToSplitItems,
  emptyBillCharges,
  hasBillCharges,
  splitChargeItems,
} from "../../services/billService";
import {
  SPLIT_CONSUMPTION,
  SPLIT_EVERYONE,
  SPLIT_SELECTED,
  getItemTotal,
  getShareTotals,
  getSharers,
  toEditorItem,
  toSavedItem,
} from "../../utils/itemSplit";
import { showToast } from "../../utils/toastService";
import {
  ensureSelfInPeople,
  getSelfSplitPerson,
  getUserMobile,
} from "../../utils/userIdentity";
import {
  getPersonFullName,
  normalizeParticipantPhone,
  toSplitPerson,
} from "../../utils/phoneUtils";
import {
  buildSplitName,
  formatBillDateLabel,
  parseSplitName,
} from "../../utils/billName";
import { createBillDetailsStyles } from "../../styles";
import { useThemedStyles } from "../../hooks/useThemedStyles";
import { useAppTheme } from "../../context/ThemeContext";
import { useBrandStatusBar } from "../../hooks/useBrandStatusBar";
import { useHardwareBack } from "../../hooks/useHardwareBack";
import { goBackOrNavigate, resetToScreen } from "../../utils/navigationHelpers";

function prepareEditorItem(item, isEditMode) {
  if (item.split) {
    return item;
  }

  if (item.split_type || isEditMode) {
    return toEditorItem(item);
  }

  return {
    ...item,
    split: SPLIT_EVERYONE,
    sharedWith: item.sharedWith || [],
  };
}

function prepareIncomingItems(rawItems = [], isEditMode = false) {
  const prepared = rawItems.map((item) => prepareEditorItem(item, isEditMode));
  return splitChargeItems(prepared);
}

export default function BillDetailsScreen({ navigation,route }) {
  const styles = useThemedStyles(createBillDetailsStyles);
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  useBrandStatusBar();
  const isEditMode = route.params?.mode === "edit";
  const editBillId = route.params?.billId || route.params?.editBill?._id || "";
  const returnScreen = route.params?.returnScreen || (isEditMode ? "CreatedSplits" : "MyOwe");
  const [people, setPeople] = useState([]);
  const [items, setItems] = useState([]);
  const [charges, setCharges] = useState(emptyBillCharges());
  const [editingItemId, setEditingItemId] = useState(null);
  const [editingCharges, setEditingCharges] = useState(false);
  const [billDateLabel, setBillDateLabel] = useState(formatBillDateLabel());
  const [billPromptName, setBillPromptName] = useState("");
  const [saving, setSaving] = useState(false);
  const [editHydrated, setEditHydrated] = useState(!isEditMode);
  const { getStatus } = useAppUsers(
    people.filter((person) => person.source !== "self").map((person) => person.phone)
  );

  const handleLeaveDetails = useCallback(() => {
    goBackOrNavigate(navigation, { screen: returnScreen });
  }, [navigation, returnScreen]);

  useHardwareBack(
    useCallback(() => {
      handleLeaveDetails();
      return true;
    }, [handleLeaveDetails])
  );

  const split_name = buildSplitName(billDateLabel, billPromptName);
  const chargeItems = chargesToSplitItems(charges);
  const splitItems = [...items, ...chargeItems];

  useEffect(() => {
    if (!isEditMode || editHydrated) {
      return;
    }

    const bill = route.params?.editBill;
    if (!bill) {
      setEditHydrated(true);
      return;
    }

    let cancelled = false;
    const hydrateEdit = async () => {
      const selfPerson = await getSelfSplitPerson();
      if (cancelled) {
        return;
      }

      const mappedPeople = (bill.people || []).map((person) => ({
        ...toSplitPerson(person),
        phone: normalizeParticipantPhone(person.phone),
        source: person.source,
      }));

      const prepared = prepareIncomingItems(bill.items || [], true);
      setPeople(ensureSelfInPeople(mappedPeople, selfPerson));
      setItems(prepared.items);
      setCharges(bill.meta?.bill_charges || prepared.charges);

      const parsed = parseSplitName(bill.split_name || "");
      setBillDateLabel(parsed.dateLabel || formatBillDateLabel());
      setBillPromptName(parsed.promptName);
      setEditHydrated(true);
    };

    hydrateEdit();
    return () => {
      cancelled = true;
    };
  }, [isEditMode, editHydrated, route.params?.editBill]);

  useEffect(() => {
    if (isEditMode && !editHydrated) {
      return;
    }

    let cancelled = false;

    const hydratePeople = async () => {
      const selfPerson = await getSelfSplitPerson();
      if (cancelled) {
        return;
      }

      const fromRoute = Array.isArray(route.params?.selectedPeople)
        ? route.params.selectedPeople.map((person) => ({
            ...toSplitPerson(person),
            phone: normalizeParticipantPhone(person.phone),
          }))
        : null;

      if (fromRoute) {
        setPeople(ensureSelfInPeople(fromRoute, selfPerson));
      } else if (!isEditMode) {
        setPeople(ensureSelfInPeople([], selfPerson));
      }
    };

    hydratePeople();

    return () => {
      cancelled = true;
    };
  }, [route.params?.selectedPeople, isEditMode, editHydrated]);

  useEffect(() => {
    if (!route.params?.Items?.length && !route.params?.billCharges) {
      return;
    }

    if (route.params?.Items?.length) {
      const prepared = prepareIncomingItems(route.params.Items, isEditMode);
      setItems(prepared.items);
      if (route.params?.billCharges) {
        setCharges(route.params.billCharges);
      } else if (hasBillCharges(prepared.charges)) {
        setCharges(prepared.charges);
      }
      return;
    }

    if (route.params?.billCharges) {
      setCharges(route.params.billCharges);
    }
  }, [route.params?.Items, route.params?.billCharges, isEditMode]);

  useEffect(() => {
    if (isEditMode && !route.params?.selectedPeople && route.params?.editBill) {
      return;
    }

    if (route.params?.split_name) {
      const parsed = parseSplitName(route.params.split_name);
      setBillDateLabel(parsed.dateLabel || formatBillDateLabel());
      setBillPromptName(parsed.promptName);
      return;
    }

    if (route.params?.merchant) {
      setBillDateLabel((prev) => prev || formatBillDateLabel());
      setBillPromptName((prev) => prev || String(route.params.merchant).slice(0, 80));
      return;
    }

    if (!isEditMode) {
      setBillDateLabel((prev) => prev || formatBillDateLabel());
    }
  }, [route.params?.split_name, route.params?.merchant, isEditMode, route.params?.selectedPeople, route.params?.editBill]);

  const addNewItem = () => {
    const newItem = {
      id: Date.now().toString(),
      name: `Item ${items.length + 1}`,
      qty: 1,
      price: 0,
      split: SPLIT_EVERYONE,
      sharedWith: [],
    };

    setItems((prev) => [...prev, newItem]);
    setEditingItemId(newItem.id);
  };

  const updateItemText = (id, field, value) => {
    setItems(prev =>
      prev.map(item =>
        item.id === id
          ? { ...item, [field]: field === "name" ? String(value) || "" : value }
          : item
      )
    );
  };

  const updateItem = (id, field, value) => {
    setItems(prev =>
      prev.map(item =>
        item.id === id
          ? { ...item, [field]: field === "qty" || field === "price" ? Number(value) || 0 : value }
          : item
      )
    );
  };

  const updateCharge = (field, value) => {
    setCharges((prev) => ({
      ...prev,
      [field]: Math.max(0, Number(value) || 0),
    }));
  };

  const toggleSharer = (id, personId) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) {
          return item;
        }
        const current = item.sharedWith || [];
        return {
          ...item,
          sharedWith: current.includes(personId)
            ? current.filter((entry) => entry !== personId)
            : [...current, personId],
        };
      })
    );
  };

  const itemsSubtotal = items.reduce((sum, item) => sum + getItemTotal(item), 0);
  const totalAmount = Number(
    (itemsSubtotal + Number(charges.tax || 0) + Number(charges.service_charge || 0) - Number(charges.discount || 0)).toFixed(2)
  );
  const shareTotals = getShareTotals(splitItems, people);

   const buildBillPayload = (creatorMobile = "", peopleList = people, existingMeta = null) => {
  const totalPeople = peopleList.length;

  return {
    split_name: String(split_name || "").trim(),
    bill_summary: {
      total_amount: totalAmount,
      total_items: items.length,
      total_people: totalPeople,
    },

    people: peopleList.map((p) => {
      const person = toSplitPerson(p);
      return {
        id: person.id,
        name: person.name,
        firstname: person.firstname,
        lastname: person.lastname,
        phone: normalizeParticipantPhone(person.phone),
        ...(person.status ? { status: person.status } : {}),
        ...(person.settlement ? { settlement: person.settlement } : {}),
      };
    }),
    meta: {
          created_at: existingMeta?.created_at || new Date().toISOString(),
          created_by: existingMeta?.created_by || 'mobile_app_ui',
          creator_mobile: creatorMobile
            ? normalizeParticipantPhone(creatorMobile)
            : existingMeta?.creator_mobile,
          bill_charges: charges,
        },
    items: splitItems.map((item) => toSavedItem(item, peopleList)),

    created_at: existingMeta?.created_at || new Date().toISOString(),
  };
};

  const handleFinalSubmit = async () => {
    if (saving) {
      return;
    }

    if (!String(split_name || "").trim()) {
      showToast("danger", "Bill name required", "Enter a name for this bill");
      return;
    }

    const selfPerson = await getSelfSplitPerson();
    const peopleWithSelf = ensureSelfInPeople(people, selfPerson);

    if (!peopleWithSelf.length) {
      showToast("danger", "Add people", "Select at least one person for this split");
      return;
    }

    if (!items.length) {
      showToast("danger", "Add items", "Add at least one bill item");
      return;
    }

    const unassigned = items.find(
      (item) => item.split === SPLIT_SELECTED && !getSharers(item, peopleWithSelf).length
    );
    if (unassigned) {
      showToast("danger", "Choose who shares", `Select at least one person for ${unassigned.name}`);
      return;
    }

    const creatorMobile = await getUserMobile();
    const existingMeta = route.params?.editBill?.meta || null;
    const payload = buildBillPayload(creatorMobile, peopleWithSelf, existingMeta);
    setPeople(peopleWithSelf);
    setSaving(true);

    try {
      if (isEditMode) {
        if (!editBillId) {
          showToast("danger", "Could not update", "Missing bill id");
          return;
        }

        const response = await updateSplit({
          id: editBillId,
          split_name: payload.split_name,
          people: payload.people,
          items: payload.items,
          bill_summary: payload.bill_summary,
          meta: payload.meta,
        });

        if (!response.success) {
          showToast(
            "danger",
            "Could not update",
            response.message || response.detail || "Try again"
          );
          return;
        }

        showToast("info", "Bill updated", "Your changes have been saved.");
        if (returnScreen === "ManageSettlement" && response.updated_doc) {
          navigation.navigate("ManageSettlement", {
            bill: response.updated_doc,
            userMobile: creatorMobile,
          });
        } else {
          goBackOrNavigate(navigation, { screen: returnScreen });
        }
        return;
      }

      const response = await MyOweAdd(payload);

      if (response.status) {
        await notifySplitParticipants({
          splitName: split_name,
          people: peopleWithSelf,
          creatorMobile,
          totalAmount: totalAmount,
          serverResult: response.notifications,
        });

        showToast("info", "Split created", "Your bill split has been saved.");
        resetToScreen(navigation, "MyOwe");
      } else {
        showToast("danger", "Could not save", response.message || "Try again");
      }
    } finally {
      setSaving(false);
    }
  };

  const renderItem = ({ item }) => {
    const sharers = getSharers(item, people);
    const itemTotal = getItemTotal(item);
    const perHead = sharers.length ? (itemTotal / sharers.length).toFixed(2) : "0.00";
    const isEditing = editingItemId === item.id;
    const splitType = item.split || SPLIT_EVERYONE;

    return (
    <View style={styles.card}>
      <View style={styles.itemActions}>
        <TouchableOpacity
          style={[styles.itemActionBtn, styles.itemEditBtn]}
          onPress={() => setEditingItemId(isEditing ? null : item.id)}
          accessibilityLabel={isEditing ? `Done editing ${item.name}` : `Edit ${item.name}`}
        >
          <MaterialCommunityIcons
            name={isEditing ? "check" : "pencil-outline"}
            size={16}
            color={colors.primary}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.itemActionBtn, styles.itemRemoveBtn]}
          onPress={() => {
            setItems(prev => prev.filter(entry => entry.id !== item.id));
            if (isEditing) {
              setEditingItemId(null);
            }
          }}
          accessibilityLabel={`Remove ${item.name}`}
        >
          <MaterialCommunityIcons name="close" size={16} color={colors.danger} />
        </TouchableOpacity>
      </View>

      {isEditing ? (
        <TextInput
          style={styles.standardinput}
          keyboardType="default"
          value={String(item.name)}
          onChangeText={val => updateItemText(item.id, "name", val)}
        />
      ) : (
        <Text style={styles.itemName}>{item.name}</Text>
      )}

      <View style={styles.row}>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Qty</Text>
          {isEditing ? (
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={String(item.qty)}
              onChangeText={val => updateItem(item.id, "qty", val)}
            />
          ) : (
            <Text style={styles.listValue}>{item.qty}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Price</Text>
          {isEditing ? (
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={String(item.price)}
              onChangeText={val => updateItem(item.id, "price", val)}
            />
          ) : (
            <Text style={styles.listValue}>₹ {Number(item.price || 0).toFixed(2)}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Total</Text>
          <Text style={styles.total}>
            ₹ {itemTotal.toFixed(2)}
          </Text>
        </View>
      </View>

      {splitType === SPLIT_CONSUMPTION ? (
        <Text style={styles.shareHint}>
          Quantities for this item are entered on Settle Bill.
        </Text>
      ) : (
        <>
          <Text style={styles.shareLabel}>Shared by</Text>
          <View style={styles.splitRow}>
            <SplitButton
              styles={styles}
              label="Everyone"
              active={splitType === SPLIT_EVERYONE || splitType === "equal"}
              onPress={() => updateItem(item.id, "split", SPLIT_EVERYONE)}
            />
            <SplitButton
              styles={styles}
              label="Selected"
              active={splitType === SPLIT_SELECTED}
              onPress={() => updateItem(item.id, "split", SPLIT_SELECTED)}
            />
          </View>

          {splitType === SPLIT_SELECTED ? (
            <View style={styles.sharerList}>
              {people.map((person) => {
                const selected = (item.sharedWith || []).includes(person.id);
                const name = getPersonFullName(person) || "Unknown";
                return (
                  <TouchableOpacity
                    key={person.id}
                    style={[styles.participantChip, selected ? styles.chip_self : styles.chip_open]}
                    onPress={() => toggleSharer(item.id, person.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                  >
                    <MaterialCommunityIcons
                      name={selected ? "check-circle" : "checkbox-blank-circle-outline"}
                      size={16}
                      color={selected ? colors.primary : colors.muted}
                      style={styles.sharerIcon}
                    />
                    <Text style={styles.chipName} numberOfLines={1}>
                      {person.source === "self" ? `${name} (You)` : name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.shareHint}>
            {splitType === SPLIT_SELECTED
              ? sharers.length
                ? `₹${perHead} each · ${sharers.length} of ${people.length} people`
                : "Tap the people who shared this item."
              : sharers.length
                ? `₹${perHead} each · ${people.length} people`
                : ""}
          </Text>
        </>
      )}
    </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.statusBarFill, { height: insets.top }]} />
      <FlatList
        data={items}
        extraData={{ people, editingItemId, charges, editingCharges }}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 120 }}
        ListHeaderComponent={
      <>
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", width: "100%" }}>
          <View style={{ flex: 1 }}>
            {isEditMode ? (
              <Text style={styles.billNameLabel}>Edit bill</Text>
            ) : null}
            <Text style={styles.amount}>₹ {totalAmount.toFixed(2)}</Text>
          </View>

          <TouchableOpacity
            style={[styles.addItemBtn, { marginLeft: "auto" }]}
            onPress={addNewItem}
          >
            <MaterialCommunityIcons name="plus" size={30} color="white" />
          </TouchableOpacity>
        </View>

        <View style={{ marginTop: 14 }}>
          <Text style={styles.billNameLabel}>Bill name</Text>
          <View style={styles.dateChip}>
            <Text style={styles.dateChipText}>{billDateLabel}</Text>
          </View>
          <TextInput
            style={styles.splitinput}
            value={billPromptName}
            onChangeText={setBillPromptName}
            placeholder="What is this for? (Dinner, Uber, Rent)"
            placeholderTextColor={colors.textMuted}
            maxLength={80}
          />
          <Text style={styles.billNameHint}>Saved as {split_name}</Text>
        </View>
      </View>

      <View style={styles.addPeopleContainer}>
        <Text style={styles.sectionLabel}>Add people</Text>
        <View style={styles.peopleRow}>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() =>
              navigation.navigate("People", {
                selectedPeople: people,
                Items: items,
                billCharges: charges,
                split_name: split_name,
                mode: isEditMode ? "edit" : undefined,
                billId: editBillId || undefined,
                editBill: route.params?.editBill,
                returnScreen,
              })
            }
          >
            <Text style={styles.plus}>+</Text>
          </TouchableOpacity>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.participantsStrip}
            style={styles.participantsStripWrap}
          >
            {people.map((item) => {
              const fullName = getPersonFullName(item) || "Unknown";
              const label =
                item.source === "self" ? `${fullName} (You)` : fullName;
              const isGuest = item.source !== "self" && getStatus(item.phone) === "guest";
              const share = shareTotals[item.id] || 0;

              return (
                <TouchableOpacity
                  key={item.id}
                  disabled={!isGuest}
                  activeOpacity={0.7}
                  accessibilityLabel={isGuest ? `Invite ${fullName} to AllSplit` : label}
                  onPress={() =>
                    sendAppInvite({ person: item, splitName: split_name, amount: share })
                  }
                  style={[
                    styles.participantChip,
                    item.source === "self"
                      ? styles.chip_self
                      : styles.chip_open,
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      item.source === "self"
                        ? styles.dot_self
                        : styles.dot_open,
                    ]}
                  />
                  <View style={styles.chipBody}>
                    <Text style={styles.chipName} numberOfLines={1}>
                      {label}
                    </Text>
                    <Text style={styles.chipMeta} numberOfLines={1}>
                      ₹{share.toFixed(2)}
                      {isGuest ? <Text style={styles.chipInvite}> · Invite</Text> : null}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {items.length ? (
        <Text style={styles.listHint}>Use the pencil to correct an item, or the close icon to remove it.</Text>
      ) : null}

      </>
        }
        ListFooterComponent={
          <>
            {hasBillCharges(charges) || editingCharges ? (
              <View style={styles.summaryCard}>
                <View style={styles.summaryHeader}>
                  <Text style={styles.summaryTitle}>Bill summary</Text>
                  <TouchableOpacity onPress={() => setEditingCharges((prev) => !prev)}>
                    <Text style={styles.secondaryActionText}>
                      {editingCharges ? "Done" : "Correct"}
                    </Text>
                  </TouchableOpacity>
                </View>
                <SummaryRow
                  styles={styles}
                  label="Items"
                  value={itemsSubtotal}
                  editing={false}
                />
                {(Number(charges.tax) > 0 || editingCharges) ? (
                  <SummaryRow
                    styles={styles}
                    label="Tax"
                    value={charges.tax}
                    editing={editingCharges}
                    onChange={(value) => updateCharge("tax", value)}
                  />
                ) : null}
                {(Number(charges.service_charge) > 0 || editingCharges) ? (
                  <SummaryRow
                    styles={styles}
                    label="Service & other charges"
                    value={charges.service_charge}
                    editing={editingCharges}
                    onChange={(value) => updateCharge("service_charge", value)}
                  />
                ) : null}
                {(Number(charges.discount) > 0 || editingCharges) ? (
                  <SummaryRow
                    styles={styles}
                    label="Discount"
                    value={-Number(charges.discount || 0)}
                    editing={editingCharges}
                    onChange={(value) => updateCharge("discount", value)}
                    editValue={charges.discount}
                  />
                ) : null}
                <SummaryRow
                  styles={styles}
                  label="Total"
                  value={totalAmount}
                  editing={false}
                  strong
                />
              </View>
            ) : null}
          </>
        }
      />

      <TouchableOpacity
  style={[
    styles.proceedBtn,
    { bottom: Math.max(insets.bottom, 16) + 16 },
    saving && { opacity: 0.7 },
  ]}
  onPress={handleFinalSubmit}
  disabled={saving}
>
  <MaterialCommunityIcons
    name={isEditMode ? "content-save" : "chevron-right"}
    size={30}
    color="white"
  />
</TouchableOpacity>
    </View>
  );
}

function SplitButton({ styles, label, active, onPress }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.splitBtn,
        active && styles.splitBtnActive,
      ]}
    >
      <Text style={[styles.splitText, active && styles.splitTextActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function SummaryRow({ styles, label, value, editing, onChange, editValue, strong }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, strong && styles.summaryStrong]}>{label}</Text>
      {editing ? (
        <TextInput
          style={styles.summaryInput}
          keyboardType="numeric"
          value={String(editValue ?? value ?? 0)}
          onChangeText={onChange}
        />
      ) : (
        <Text style={[styles.summaryValue, strong && styles.summaryStrong]}>
          ₹ {Number(value || 0).toFixed(2)}
        </Text>
      )}
    </View>
  );
}
