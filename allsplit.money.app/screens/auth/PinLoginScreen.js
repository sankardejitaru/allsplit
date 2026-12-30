import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import DeviceInfo from "react-native-device-info";
import AuthShell from "../../Components/auth/AuthShell";
import { loginWithPin } from "../../services/authService";
import { createPinStyles, createPinLoginScreenStyles } from "../../styles";
import { useThemedStyles } from "../../hooks/useThemedStyles";
import { showToast } from "../../utils/toastService";

export default function PinLoginScreen({ navigation }) {
  const styles = useThemedStyles(createPinStyles);
  const localStyles = useThemedStyles(createPinLoginScreenStyles);
  const [pin, setPin] = useState(["", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const inputs = [];

  const submitPin = async (pinValue) => {
    if (pinValue.length !== 4 || loading) {
      return;
    }

    try {
      setLoading(true);
      const payload = {
        device_id: await DeviceInfo.getUniqueId(),
        pin: pinValue,
      };

      const res = await loginWithPin(payload);

      if (res?.success) {
        await AsyncStorage.setItem("LoginId", res.LoginId);
        navigation.replace("Dashboard");
        return;
      }

      setPin(["", "", "", ""]);
      showToast("danger", "Invalid PIN", "Please try again");
    } catch (error) {
      showToast("danger", "Login failed", "Please try again");
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (text, index) => {
    const next = [...pin];
    next[index] = text.replace(/\D/g, "").slice(-1);
    setPin(next);

    if (text && index < 3) {
      inputs[index + 1]?.focus();
    }

    const joined = next.join("");
    if (joined.length === 4) {
      submitPin(joined);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Enter your 4-digit PIN to continue."
      footer={
        <TouchableOpacity onPress={() => navigation.replace("Login")}>
          <Text style={localStyles.forgotText}>Forgot PIN? Register again</Text>
        </TouchableOpacity>
      }
    >
      <View style={styles.pinContainer}>
        {pin.map((digit, index) => (
          <TextInput
            key={index}
            ref={(ref) => {
              inputs[index] = ref;
            }}
            style={styles.pinBox}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={1}
            value={digit}
            onChangeText={(text) => handleChange(text, index)}
          />
        ))}
      </View>

      <TouchableOpacity
        style={[styles.button, loading && { opacity: 0.7 }]}
        onPress={() => submitPin(pin.join(""))}
        disabled={loading || pin.join("").length !== 4}
      >
        <Text style={styles.buttonText}>
          {loading ? "Signing in..." : "Sign in"}
        </Text>
      </TouchableOpacity>
    </AuthShell>
  );
}
