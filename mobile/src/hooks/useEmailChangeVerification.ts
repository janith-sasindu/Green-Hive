import { useCallback, useState } from "react";
import { authApi, extractAuthErrorMessage } from "../api/authApi";
import { EMAIL_VALIDATION_MESSAGE, isValidEmail } from "../utils/validation";

/**
 * Shared state and handlers for verifying a newly entered email address with an OTP
 * before allowing profile edits to be saved.
 */
export function useEmailChangeVerification(email: string, originalEmail: string) {
    const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
    const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
    const [otpSending, setOtpSending] = useState(false);
    const [otpVerifying, setOtpVerifying] = useState(false);
    const [otpModalVisible, setOtpModalVisible] = useState(false);
    const [wrongOtpVisible, setWrongOtpVisible] = useState(false);
    const [wrongOtpMessage, setWrongOtpMessage] = useState("");
    const [sendOtpError, setSendOtpError] = useState("");

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedOriginal = originalEmail.trim().toLowerCase();
    const emailChanged = normalizedEmail !== normalizedOriginal;
    const newEmailVerified =
        emailChanged &&
        verifiedEmail === normalizedEmail &&
        Boolean(emailVerificationToken);
    const isEmailReadyToSave = !emailChanged || newEmailVerified;
    const canClickVerify =
        emailChanged &&
        !newEmailVerified &&
        isValidEmail(normalizedEmail) &&
        normalizedEmail.length <= 150 &&
        !otpSending;

    const resetVerification = useCallback(() => {
        setVerifiedEmail(null);
        setEmailVerificationToken(null);
        setOtpSending(false);
        setOtpVerifying(false);
        setOtpModalVisible(false);
        setWrongOtpVisible(false);
        setWrongOtpMessage("");
        setSendOtpError("");
    }, []);

    const sendOtp = useCallback(async (): Promise<boolean> => {
        if (!isValidEmail(normalizedEmail) || normalizedEmail.length > 150) {
            setSendOtpError(EMAIL_VALIDATION_MESSAGE);
            return false;
        }
        setSendOtpError("");
        setOtpSending(true);
        try {
            await authApi.sendOtp(normalizedEmail);
            setOtpModalVisible(true);
            return true;
        } catch (err) {
            const msg = extractAuthErrorMessage(err, "Unable to send OTP to this email.");
            setOtpModalVisible(false);
            setSendOtpError(msg);
            return false;
        } finally {
            setOtpSending(false);
        }
    }, [normalizedEmail]);

    const verifyOtp = useCallback(
        async (code: string) => {
            setOtpVerifying(true);
            try {
                const res = await authApi.verifyOtp(normalizedEmail, code);
                setVerifiedEmail(normalizedEmail);
                setEmailVerificationToken(res.emailVerificationToken);
                setOtpModalVisible(false);
                setSendOtpError("");
            } catch (err) {
                const msg = extractAuthErrorMessage(
                    err,
                    "Wrong OTP. Please check the code and verify again."
                );
                setOtpModalVisible(false);
                setWrongOtpMessage(msg);
                setWrongOtpVisible(true);
            } finally {
                setOtpVerifying(false);
            }
        },
        [normalizedEmail]
    );

    return {
        normalizedEmail,
        emailChanged,
        newEmailVerified,
        isEmailReadyToSave,
        canClickVerify,
        emailVerificationToken,
        otpSending,
        otpVerifying,
        otpModalVisible,
        wrongOtpVisible,
        wrongOtpMessage,
        sendOtpError,
        setSendOtpError,
        sendOtp,
        verifyOtp,
        resetVerification,
        closeOtpModal: () => setOtpModalVisible(false),
        closeWrongOtp: () => setWrongOtpVisible(false),
    };
}
