'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Dropdown, Spinner } from 'react-bootstrap';
import {
  BsCheckCircleFill,
  BsClockFill,
  BsLightningChargeFill,
  BsPerson,
  BsTelephone,
  BsTv,
  BsWallet2,
  BsWifi,
  BsXCircleFill,
} from 'react-icons/bs';
import confetti from 'canvas-confetti';
import { useLayoutContext, currency } from '@/app/states';
import { toast } from 'react-hot-toast';
import { useTransactionPin } from '@/app/hooks/useTransactionPin';
import { type UtilityReceipt } from '@/app/components/Profile/Utility/UtilityReceiptCard';
import UtilityReceiptModal from '@/app/components/Profile/Utility/UtilityReceiptModal';
import {
  buyAirtime,
  buyData,
  buyElectricity,
  buyTv,
  electricityMeterLimits,
  fetchDataVariations,
  DATA_PLAN_CATEGORIES,
  groupDataPlans,
  parseDataPlanLabel,
  type DataPlanCategory,
  fetchElectricityProviders,
  fetchTvProviders,
  fetchTvVariations,
  fetchUtilityNetworks,
  detectUtilityNetwork,
  displayProviderLabel,
  isInFlightPurchaseStatus,
  isValidMeterNumber,
  isValidTvBillers,
  isValidUtilityPhone,
  normalizeUtilityPhone,
  PROCESSING_PURCHASE_MESSAGE,
  recoverUtilityPurchase,
  sanitizeMeterInput,
  sanitizeTvBillersInput,
  sanitizeUtilityPhoneInput,
  tvBillersLimits,
  UtilityPurchaseError,
  verifyUtilityBill,
  type DataVariation,
  type UtilityNetwork,
  type UtilityProvider,
  type VerifyResult,
} from '@/app/helpers/utility-api';
import { mapTransactionToReceipt, normalizeElectricityToken, resolveReceiptReference } from '@/app/helpers/utility-receipt';

type TabType = 'airtime' | 'data' | 'tv' | 'electricity';
type TvMode = 'renew' | 'change';
type MeterType = 'prepaid' | 'postpaid';

const QUICK_AMOUNTS = [100, 200, 500, 1000];

function fireConfetti() {
  const duration = 3 * 1000;
  const animationEnd = Date.now() + duration;
  const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 10000 };
  const randomInRange = (min: number, max: number) => Math.random() * (max - min) + min;

  const interval = setInterval(() => {
    const timeLeft = animationEnd - Date.now();
    if (timeLeft <= 0) return clearInterval(interval);

    const particleCount = 50 * (timeLeft / duration);
    confetti({ ...defaults, particleCount, origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 } });
    confetti({ ...defaults, particleCount, origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 } });
  }, 250);
}

type UtilityPurchaseProps = {
  onStatusChange?: (complete: boolean) => void;
};

const UtilityPurchase = ({ onStatusChange }: UtilityPurchaseProps) => {
  const { account: profile, refreshAccount } = useLayoutContext();
  const { requestTransactionPin, PinModal } = useTransactionPin();
  const [activeTab, setActiveTab] = useState<TabType>('airtime');

  const [networks, setNetworks] = useState<UtilityNetwork[]>([]);
  const [selectedNetwork, setSelectedNetwork] = useState('');
  const [phoneNumber, setPhoneNumber] = useState(
    () => sanitizeUtilityPhoneInput(profile?.phone_number || ''),
  );
  const [amount, setAmount] = useState('');
  const [dataPlans, setDataPlans] = useState<DataVariation[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<DataVariation | null>(null);
  const [dataCategory, setDataCategory] = useState<DataPlanCategory>('daily');

  const [tvProviders, setTvProviders] = useState<UtilityProvider[]>([]);
  const [selectedTvProvider, setSelectedTvProvider] = useState('');
  const [smartcard, setSmartcard] = useState('');
  const [tvVerification, setTvVerification] = useState<VerifyResult | null>(null);
  const [tvMode, setTvMode] = useState<TvMode>('renew');
  const [tvRenewAmount, setTvRenewAmount] = useState('');
  const [tvPlans, setTvPlans] = useState<DataVariation[]>([]);
  const [selectedTvPlan, setSelectedTvPlan] = useState<DataVariation | null>(null);
  const [verifyingTv, setVerifyingTv] = useState(false);
  const [tvVerifyError, setTvVerifyError] = useState<string | null>(null);

  const [electricityProviders, setElectricityProviders] = useState<UtilityProvider[]>([]);
  const [selectedElectricityProvider, setSelectedElectricityProvider] = useState('');
  const [meterNumber, setMeterNumber] = useState('');
  const [meterType, setMeterType] = useState<MeterType>('prepaid');
  const [electricityVerification, setElectricityVerification] = useState<VerifyResult | null>(null);
  const [electricityAmount, setElectricityAmount] = useState('');
  const [verifyingElectricity, setVerifyingElectricity] = useState(false);
  const [electricityVerifyError, setElectricityVerifyError] = useState<string | null>(null);

  const [loadingPlans, setLoadingPlans] = useState(false);
  const [loading, setLoading] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<UtilityReceipt | null>(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  useEffect(() => {
    onStatusChange?.(Boolean(receipt));
    return () => onStatusChange?.(false);
  }, [receipt, onStatusChange]);

  const balance = Number(profile?.wallet_balance || 0);
  const airtimeValue = Number(amount);
  const electricityValue = Number(electricityAmount);
  const tvPurchaseAmount = tvMode === 'renew'
    ? Number(tvVerification?.renewal_amount || tvRenewAmount || 0)
    : Number(selectedTvPlan?.amount || 0);

  const groupedDataPlans = useMemo(() => groupDataPlans(dataPlans), [dataPlans]);
  const dataDurationTabs = DATA_PLAN_CATEGORIES.filter((tab) => groupedDataPlans[tab.id].length > 0);
  const activeDataCategory = dataDurationTabs.some((tab) => tab.id === dataCategory)
    ? dataCategory
    : (dataDurationTabs[0]?.id ?? 'daily');
  const visibleDataPlans = groupedDataPlans[activeDataCategory] ?? [];

  const tvLimits = useMemo(() => tvBillersLimits(selectedTvProvider), [selectedTvProvider]);
  const meterLimits = useMemo(
    () => electricityMeterLimits(selectedElectricityProvider),
    [selectedElectricityProvider],
  );
  const selectedElectricity = electricityProviders.find(
    (p) => p.name === selectedElectricityProvider,
  );

  const canPurchase = useMemo(() => {
    const hasValidPhone = isValidUtilityPhone(phoneNumber);
    const hasValidSmartcard = isValidTvBillers(smartcard, selectedTvProvider);
    const hasValidMeter = isValidMeterNumber(meterNumber, selectedElectricityProvider);

    if (activeTab === 'airtime') {
      return Boolean(selectedNetwork) && hasValidPhone && airtimeValue >= 50 && airtimeValue <= balance;
    }
    if (activeTab === 'data') {
      return Boolean(selectedNetwork) && hasValidPhone && Boolean(selectedPlan) && (selectedPlan?.amount ?? 0) <= balance;
    }
    if (activeTab === 'tv') {
      if (!selectedTvProvider || !hasValidSmartcard || !tvVerification) return false;
      if (tvMode === 'renew') return tvPurchaseAmount > 0 && tvPurchaseAmount <= balance;
      return Boolean(selectedTvPlan) && tvPurchaseAmount > 0 && tvPurchaseAmount <= balance;
    }
    if (!selectedElectricityProvider || !hasValidMeter || !electricityVerification) return false;
    if (meterType === 'postpaid') {
      const bill = electricityVerification.outstanding_balance ?? 0;
      return bill > 0 && bill <= balance;
    }
    return electricityValue >= (electricityVerification.minimum_amount ?? 500) && electricityValue <= balance;
  }, [
    activeTab,
    airtimeValue,
    balance,
    electricityValue,
    electricityVerification,
    meterNumber,
    meterType,
    phoneNumber,
    selectedElectricityProvider,
    selectedNetwork,
    selectedPlan,
    selectedTvPlan,
    selectedTvProvider,
    smartcard,
    tvMode,
    tvPurchaseAmount,
    // tvRenewAmount,
    tvVerification,
  ]);

  useEffect(() => {
    fetchUtilityNetworks().then((list) => {
      setNetworks(list);
    });
    fetchTvProviders()
      .then((list) => {
        setTvProviders(list);
        if (list[0]) setSelectedTvProvider(list[0].name);
      })
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : 'Could not load TV providers');
      });
    fetchElectricityProviders()
      .then((list) => {
        setElectricityProviders(list);
        if (list[0]) setSelectedElectricityProvider(list[0].name);
      })
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : 'Could not load electricity providers');
      });
  }, []);

  useEffect(() => {
    if (activeTab !== 'airtime' && activeTab !== 'data') return;
    setSelectedNetwork(detectUtilityNetwork(phoneNumber, networks) || '');
  }, [activeTab, phoneNumber, networks]);

  useEffect(() => {
    if (activeTab !== 'data') return;
    if (!selectedNetwork) {
      setDataPlans([]);
      setSelectedPlan(null);
      return;
    }
    setLoadingPlans(true);
    fetchDataVariations(selectedNetwork)
      .then((plans) => {
        setDataPlans(plans);
        setSelectedPlan(null);
      })
      .finally(() => setLoadingPlans(false));
  }, [activeTab, selectedNetwork]);

  useEffect(() => {
    if (activeTab !== 'tv' || tvMode !== 'change' || !selectedTvProvider) return;
    setLoadingPlans(true);
    fetchTvVariations(selectedTvProvider)
      .then((plans) => {
        setTvPlans(plans);
        setSelectedTvPlan(null);
      })
      .finally(() => setLoadingPlans(false));
  }, [activeTab, selectedTvProvider, tvMode]);

  useEffect(() => {
    setTvVerification(null);
    setSelectedTvPlan(null);
    setTvRenewAmount('');
    setTvVerifyError(null);
  }, [selectedTvProvider, smartcard]);

  useEffect(() => {
    setSmartcard((prev) => sanitizeTvBillersInput(prev, selectedTvProvider));
  }, [selectedTvProvider]);

  useEffect(() => {
    setElectricityVerification(null);
    setElectricityAmount('');
    setElectricityVerifyError(null);
  }, [selectedElectricityProvider, meterNumber, meterType]);

  useEffect(() => {
    setMeterNumber((prev) => sanitizeMeterInput(prev, selectedElectricityProvider));
  }, [selectedElectricityProvider]);

  useEffect(() => {
    if (meterType === 'postpaid' && electricityVerification?.outstanding_balance) {
      setElectricityAmount(String(electricityVerification.outstanding_balance));
    }
  }, [electricityVerification, meterType]);

  const handleVerifyTv = async () => {
    const label = tvLimits.kind === 'phone' ? 'phone number' : 'smartcard number';
    if (!selectedTvProvider || !smartcard.trim()) {
      setTvVerifyError(`Enter a ${label}`);
      setTvVerification(null);
      return;
    }
    if (!isValidTvBillers(smartcard, selectedTvProvider)) {
      setTvVerifyError(
        tvLimits.kind === 'phone'
          ? 'Enter a valid phone number (0XXXXXXXXXX or 234XXXXXXXXXX)'
          : `Enter a valid smartcard number (${tvLimits.min}${tvLimits.min === tvLimits.max ? '' : `–${tvLimits.max}`} digits)`,
      );
      setTvVerification(null);
      return;
    }
    setVerifyingTv(true);
    setTvVerifyError(null);
    setTvVerification(null);
    try {
      const result = await verifyUtilityBill({
        category: 'tv',
        provider: selectedTvProvider,
        billers_code:
          tvLimits.kind === 'phone' ? normalizeUtilityPhone(smartcard) : smartcard.trim(),
      });
      setTvVerification(result.verification);
      setTvRenewAmount('');
      if (!result.verification.renewal_amount) {
        setLoadingPlans(true);
        fetchTvVariations(selectedTvProvider)
          .then((plans) => setTvPlans(plans))
          .finally(() => setLoadingPlans(false));
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Verification failed';
      setTvVerification(null);
      setTvVerifyError(message);
    } finally {
      setVerifyingTv(false);
    }
  };

  const handleVerifyElectricity = async () => {
    if (!selectedElectricityProvider || !meterNumber.trim()) {
      setElectricityVerifyError('Enter a meter number');
      setElectricityVerification(null);
      return;
    }
    if (!isValidMeterNumber(meterNumber, selectedElectricityProvider)) {
      setElectricityVerifyError(
        `Enter a valid meter number (${meterLimits.min}–${meterLimits.max} digits)`,
      );
      setElectricityVerification(null);
      return;
    }
    setVerifyingElectricity(true);
    setElectricityVerifyError(null);
    setElectricityVerification(null);
    try {
      const result = await verifyUtilityBill({
        category: 'electricity',
        provider: selectedElectricityProvider,
        billers_code: meterNumber.trim(),
        meter_type: meterType,
      });
      setElectricityVerification(result.verification);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Verification failed';
      setElectricityVerification(null);
      setElectricityVerifyError(message);
    } finally {
      setVerifyingElectricity(false);
    }
  };

  const showReceipt = (nextReceipt: UtilityReceipt) => {
    setReceipt(nextReceipt);
    if (nextReceipt.status === 'delivered') fireConfetti();
  };

  const handlePurchase = useCallback(async () => {
    if (activeTab === 'airtime' || activeTab === 'data') {
      if (!phoneNumber.trim()) {
        toast.error('Please enter a phone number');
        return;
      }
      if (!isValidUtilityPhone(phoneNumber)) {
        toast.error('Enter a valid phone number (0XXXXXXXXXX or 234XXXXXXXXXX)');
        return;
      }
    }
    if (activeTab === 'electricity' && phoneNumber.trim() && !isValidUtilityPhone(phoneNumber)) {
      toast.error('Enter a valid phone number (0XXXXXXXXXX or 234XXXXXXXXXX)');
      return;
    }

    const transactionPin = await requestTransactionPin();
    if (!transactionPin) return;

    setPurchaseError(null);
    setLoading(true);
    try {
      if (activeTab === 'airtime') {
        if (!selectedNetwork) {
          toast.error('Please select a network');
          return;
        }
        const value = Number(amount);
        if (!value || value < 50) {
          const message = 'Minimum airtime amount is ₦50';
          setPurchaseError(message);
          toast.error(message);
          return;
        }
        const normalizedPhone = normalizeUtilityPhone(phoneNumber);
        const result = await buyAirtime({
          network: selectedNetwork,
          phone_number: normalizedPhone,
          amount: value,
          transaction_pin: transactionPin,
        });
        await refreshAccount?.();
        showReceipt({
          type: 'Airtime',
          amount: String(value),
          recipient: normalizedPhone,
          network: selectedNetwork,
          status: (result.status as UtilityReceipt['status']) || 'delivered',
          requestId: result.request_id,
          purchasedAt: new Date().toISOString(),
        });
      } else if (activeTab === 'data') {
        if (!selectedNetwork || !selectedPlan) {
          toast.error('Please select a network and data plan');
          return;
        }
        const normalizedPhone = normalizeUtilityPhone(phoneNumber);
        const result = await buyData({
          network: selectedNetwork,
          phone_number: normalizedPhone,
          variation_code: selectedPlan.variation_code,
          amount: selectedPlan.amount,
          transaction_pin: transactionPin,
        });
        await refreshAccount?.();
        showReceipt({
          type: 'Data Bundle',
          amount: String(selectedPlan.amount),
          recipient: normalizedPhone,
          network: selectedNetwork,
          plan: selectedPlan.name,
          status: (result.status as UtilityReceipt['status']) || 'delivered',
          requestId: result.request_id,
          purchasedAt: new Date().toISOString(),
        });
      } else if (activeTab === 'tv') {
        if (!tvVerification) {
          toast.error('Please verify smartcard first');
          return;
        }
        const tvBillersCode =
          tvBillersLimits(selectedTvProvider).kind === 'phone'
            ? normalizeUtilityPhone(smartcard)
            : smartcard.trim();
        const result = await buyTv({
          provider: selectedTvProvider,
          billers_code: tvBillersCode,
          subscription_type: tvMode,
          variation_code: tvMode === 'change' ? selectedTvPlan?.variation_code : undefined,
          amount: tvPurchaseAmount,
          customer_name: tvVerification.customer_name,
          transaction_pin: transactionPin,
        });
        await refreshAccount?.();
        showReceipt({
          type: 'TV Subscription',
          amount: String(tvPurchaseAmount),
          recipient: tvBillersCode,
          network: selectedTvProvider,
          plan: tvMode === 'renew' ? tvVerification.current_bouquet : selectedTvPlan?.name,
          customerName: tvVerification.customer_name,
          billersCode: tvBillersCode,
          status: (result.status as UtilityReceipt['status']) || 'delivered',
          requestId: result.request_id,
          purchasedAt: new Date().toISOString(),
        });
      } else {
        if (!electricityVerification) {
          toast.error('Please verify meter first');
          return;
        }
        const payAmount = meterType === 'postpaid'
          ? Number(electricityVerification.outstanding_balance || 0)
          : electricityValue;
        const result = await buyElectricity({
          provider: selectedElectricityProvider,
          billers_code: meterNumber.trim(),
          meter_type: meterType,
          ...(phoneNumber.trim()
            ? { phone_number: normalizeUtilityPhone(phoneNumber) }
            : {}),
          amount: payAmount,
          customer_name: electricityVerification.customer_name,
          transaction_pin: transactionPin,
        });
        await refreshAccount?.();
        showReceipt({
          type: 'Electricity',
          amount: String(payAmount),
          recipient: meterNumber.trim(),
          network: selectedElectricityProvider,
          customerName: electricityVerification.customer_name,
          customerAddress: electricityVerification.customer_address,
          billersCode: meterNumber.trim(),
          meterType,
          token: normalizeElectricityToken(result.token) || undefined,
          units: result.units,
          status: (result.status as UtilityReceipt['status']) || 'delivered',
          requestId: result.request_id,
          purchasedAt: new Date().toISOString(),
        });
      }
    } catch (error: unknown) {
      const purchaseError = error instanceof UtilityPurchaseError ? error : null;
      const message = error instanceof Error ? error.message : PROCESSING_PURCHASE_MESSAGE;

      if (purchaseError?.confirmedFailure) {
        setPurchaseError(message);
        toast.error(message, { duration: 6000 });
        await refreshAccount?.();
        return;
      }

      await refreshAccount?.();
      const recovered = await recoverUtilityPurchase({
        requestId: purchaseError?.requestId,
        transactionId: purchaseError?.transactionId,
        productType: activeTab,
      });
      const receipt = recovered ? mapTransactionToReceipt(recovered) : null;

      if (receipt && (isInFlightPurchaseStatus(recovered?.status) || receipt.status === 'failed' || receipt.status === 'refunded')) {
        showReceipt(receipt);
        return;
      }

      setPurchaseError(PROCESSING_PURCHASE_MESSAGE);
      toast.error(PROCESSING_PURCHASE_MESSAGE, { duration: 6000 });
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    amount,
    electricityValue,
    electricityVerification,
    meterNumber,
    meterType,
    phoneNumber,
    refreshAccount,
    selectedElectricityProvider,
    selectedNetwork,
    selectedPlan,
    selectedTvPlan,
    selectedTvProvider,
    smartcard,
    tvMode,
    tvPurchaseAmount,
    tvVerification,
    requestTransactionPin,
  ]);

  const resetPurchase = () => {
    setReceipt(null);
    setShowReceiptModal(false);
    setPurchaseError(null);
    setAmount('');
    setSelectedPlan(null);
    setTvVerification(null);
    setSelectedTvPlan(null);
    setElectricityVerification(null);
    setElectricityAmount('');
  };

  const purchaseLabel = {
    airtime: 'Buy Airtime',
    data: 'Purchase Bundle',
    tv: 'Pay TV Subscription',
    electricity: 'Pay Electricity Bill',
  }[activeTab];

  if (receipt) {
    const isFailed = receipt.status === 'failed' || receipt.status === 'refunded';
    const isPending = receipt.status === 'pending';
    const HeroIcon = isFailed ? BsXCircleFill : isPending ? BsClockFill : BsCheckCircleFill;
    const heroClass = isFailed ? 'text-danger mb-3' : isPending ? 'text-warning mb-3' : 'text-success mb-3';
    const heroTitle = receipt.status === 'refunded'
      ? 'Purchase Refunded'
      : receipt.status === 'failed'
        ? 'Purchase Failed'
        : isPending
          ? 'Purchase Processing'
          : 'Purchase Successful';
    const heroSub = isFailed
      ? receipt.failureReason ||
        (receipt.status === 'refunded'
          ? 'The amount has been returned to your wallet.'
          : 'This purchase could not be completed. Check Transactions for details.')
      : isPending
        ? 'Your purchase is being processed. We will notify you when it completes.'
        : `Your ${receipt.type.toLowerCase()} purchase is complete.`;
    const reference = resolveReceiptReference(receipt);
    const destination = (() => {
      const type = receipt.type.toLowerCase();
      const meterOrDecoder = (receipt.billersCode || receipt.recipient || '').trim();
      const phone = (receipt.recipient || '').trim();
      if (type.includes('electric')) {
        return meterOrDecoder ? { label: 'Meter number', value: meterOrDecoder } : null;
      }
      if (type.includes('tv')) {
        return meterOrDecoder ? { label: 'Decoder number', value: meterOrDecoder } : null;
      }
      if (phone && receipt.receiptKind !== 'topup' && receipt.receiptKind !== 'booking' && receipt.receiptKind !== 'order') {
        return { label: 'Phone number', value: phone };
      }
      return null;
    })();

    return (
      <div className="utility-purchase text-center">
        <HeroIcon size={72} className={heroClass} />
        <h4 className="fw-bold mb-2">{heroTitle}</h4>
        <p className="text-secondary mb-1">{heroSub}</p>
        {destination ? (
          <div className="mb-3">
            <div className="small text-uppercase fw-semibold text-secondary mb-1" style={{ letterSpacing: '0.12em' }}>
              {destination.label}
            </div>
            <div className="font-monospace fw-bold text-body" style={{ fontSize: '1.15rem', letterSpacing: '0.04em' }}>
              {destination.value}
            </div>
          </div>
        ) : null}
        <p className="small text-secondary mb-4">Share your receipt from the receipt view or Transactions.</p>
        <div className="mb-4">
          <div className="small text-uppercase fw-semibold text-secondary mb-1" style={{ letterSpacing: '0.12em' }}>
            Reference
          </div>
          <div className="font-monospace fw-bold text-primary" style={{ fontSize: '1.15rem', letterSpacing: '0.06em' }}>
            {reference}
          </div>
        </div>
        {receipt.token ? (
          <div className="bg-light rounded-4 p-3 mb-4 text-start">
            <div className="small text-uppercase fw-semibold text-secondary mb-1">Meter token</div>
            <div className="font-monospace fw-bold">{receipt.token}</div>
            {receipt.units ? <div className="small text-secondary mt-1">{receipt.units} units</div> : null}
          </div>
        ) : null}
        <div className="d-grid gap-2">
          <Button variant="primary" className="w-100 py-3 rounded-3" onClick={() => setShowReceiptModal(true)}>
            View receipt
          </Button>
          <Button variant="outline-primary" className="w-100 py-3 rounded-3" onClick={resetPurchase}>
            Make another purchase
          </Button>
          <Link href="/user/transactions" className="small text-secondary text-decoration-none mt-1">
            View transactions
          </Link>
        </div>
        <UtilityReceiptModal receipt={showReceiptModal ? receipt : null} onClose={() => setShowReceiptModal(false)} />
        <PinModal />
      </div>
    );
  }

  return (
    <div className="utility-purchase utility-purchase-scroll">
      <div className="utility-balance-card bg-primary text-white rounded-4 p-4 mb-4 d-flex justify-content-between align-items-center">
        <div>
          <p className="small mb-1 opacity-75">Wallet Balance</p>
          <h3 className="mb-0 text-white fw-bold">
            {currency}
            {balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
          </h3>
        </div>
        <div className="utility-wallet-icon bg-white rounded-circle d-flex align-items-center justify-content-center">
          <BsWallet2 size={24} className="text-primary" />
        </div>
      </div>

      <div className="utility-toggle mb-4 p-1 rounded-4 d-flex flex-wrap gap-1" style={{ background: 'rgba(81, 67, 217, 0.12)' }}>
        {([
          ['airtime', BsTelephone, 'Airtime'],
          ['data', BsWifi, 'Data'],
          ['tv', BsTv, 'TV'],
          ['electricity', BsLightningChargeFill, 'Electricity'],
        ] as const).map(([tab, Icon, label]) => (
          <button
            key={tab}
            type="button"
            className={`utility-toggle-btn flex-fill border-0 rounded-3 py-2 px-2 d-flex align-items-center justify-content-center gap-1 ${activeTab === tab ? 'bg-white shadow-sm text-primary fw-bold' : 'bg-transparent text-secondary'}`}
            onClick={() => setActiveTab(tab)}
          >
            <Icon size={16} /> <span className="small">{label}</span>
          </button>
        ))}
      </div>

      {(activeTab === 'airtime' || activeTab === 'data') && (
        <>
          <div className="mb-4">
            <label className="small fw-semibold text-secondary mb-2 d-block">Phone Number</label>
            <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
              {networks.find((n) => n.name === selectedNetwork)?.image ? (
                <img
                  src={networks.find((n) => n.name === selectedNetwork)?.image || ''}
                  alt=""
                  className="utility-provider-logo me-2"
                />
              ) : (
                <BsPerson className="text-secondary me-2" />
              )}
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="off"
                maxLength={13}
                className="form-control border-0 bg-transparent shadow-none flex-grow-1"
                style={{ minWidth: 0 }}
                placeholder="e.g. 08012345678"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(sanitizeUtilityPhoneInput(e.target.value))}
              />
            </div>
          </div>

          {activeTab === 'airtime' ? (
            <div className="mb-4">
              <div className="d-flex gap-2 mb-3">
                {QUICK_AMOUNTS.map((chip) => {
                  const selected = amount === String(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setAmount(String(chip))}
                      className={`flex-fill border rounded-4 py-2 px-1 d-flex align-items-center justify-content-center gap-1 ${selected ? 'border-primary text-white' : 'utility-surface-card text-body'}`}
                      style={selected
                        ? { backgroundColor: 'var(--bs-primary)', boxShadow: '0 8px 16px rgba(81,67,217,0.22)' }
                        : { boxShadow: '0 6px 14px rgba(81,67,217,0.08)' }}
                    >
                      <span className={`fw-bold ${selected ? 'text-white-50' : 'text-muted'}`}>{currency}</span>
                      <span className="fw-bold">{chip.toLocaleString()}</span>
                    </button>
                  );
                })}
              </div>
              <label className="small fw-semibold text-secondary mb-2 d-block">Amount</label>
              <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
                <span className="fw-bold me-2">{currency}</span>
                <input
                  type="number"
                  className="form-control border-0 bg-transparent shadow-none fw-bold"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <p className="small text-muted mt-2 mb-0">Minimum: {currency}50</p>
            </div>
          ) : (
            <div className="mb-4">
              <div className="d-flex align-items-baseline justify-content-between gap-2 mb-2">
                <label className="small fw-semibold text-secondary mb-0">Select Plan</label>
                {selectedPlan ? (
                  <span className="small fw-bold text-primary text-end">
                    {selectedPlan.name} · {currency}{selectedPlan.amount.toLocaleString()}
                  </span>
                ) : null}
              </div>
              {loadingPlans ? (
                <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
              ) : dataPlans.length === 0 ? (
                <p className="small text-muted mb-0">
                  {selectedNetwork ? 'No data plans are available for this network.' : 'Enter a phone number to load plans.'}
                </p>
              ) : (
                <>
                  {dataDurationTabs.length > 0 ? (
                    <div className="d-flex flex-nowrap gap-2 mb-3 overflow-auto pb-1" style={{ scrollbarWidth: 'none' }}>
                      {dataDurationTabs.map((tab) => {
                        const active = activeDataCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setDataCategory(tab.id)}
                            className={`border-0 rounded-3 px-3 py-2 small fw-bold flex-shrink-0 ${active ? 'btn-primary text-white' : 'bg-light text-body'}`}
                            style={active ? { backgroundColor: 'var(--bs-primary)', color: '#fff' } : undefined}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  {visibleDataPlans.length > 0 ? (
                    <div className="row g-3">
                      {visibleDataPlans.map((plan, index) => {
                        const selected = selectedPlan === plan;
                        const { volume, duration } = parseDataPlanLabel(plan.name);
                        return (
                          <div key={`${plan.variation_code}-${plan.amount}-${index}`} className="col-6 col-md-4">
                            <button
                              type="button"
                              onClick={() => setSelectedPlan(plan)}
                              className={`utility-plan-card w-100 text-start border rounded-4 p-3 h-100 d-flex flex-column ${selected ? 'border-primary text-white' : 'utility-surface-card'}`}
                              style={selected ? { backgroundColor: 'var(--bs-primary)', boxShadow: '0 10px 24px rgba(81,67,217,0.28)' } : undefined}
                            >
                              {duration ? (
                                <span className={`badge rounded-pill mb-2 align-self-start ${selected ? 'text-bg-light text-primary' : 'text-bg-primary'}`}>
                                  {duration}
                                </span>
                              ) : null}
                              <div className={`fw-bold fs-5 mb-2 ${selected ? 'text-white' : 'text-body'}`}>{volume}</div>
                              <div className={`fw-bold mt-auto ${selected ? 'text-white' : 'text-primary'}`}>
                                {currency}{plan.amount.toLocaleString()}
                              </div>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'tv' && (
        <>
          <div className="mb-4">
            <label className="small fw-semibold text-secondary mb-2 d-block">TV Provider</label>
            <div className="row g-2">
              {tvProviders.map((p) => (
                <div key={p.name} className="col-6">
                  <button
                    type="button"
                    onClick={() => setSelectedTvProvider(p.name)}
                    className={`w-100 border rounded-4 py-3 small fw-bold d-flex flex-column align-items-center justify-content-center gap-2 ${selectedTvProvider === p.name ? 'border-primary bg-primary bg-opacity-10 text-primary' : 'bg-light'}`}
                    style={{ minHeight: 96 }}
                  >
                    {p.image ? (
                      <img src={p.image} alt="" className="utility-provider-logo" />
                    ) : null}
                    <span className="text-truncate w-100 px-1">{displayProviderLabel(p.label)}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="mb-3">
            <label className="small fw-semibold text-secondary mb-2 d-block">
              {tvLimits.kind === 'phone' ? 'Phone Number' : 'Smartcard Number'}
            </label>
            <div className="d-flex gap-2">
              <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light flex-grow-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={tvLimits.max}
                  className="form-control border-0 bg-transparent shadow-none"
                  placeholder={tvLimits.kind === 'phone' ? 'e.g. 08011111111' : 'e.g. 1212121212'}
                  value={smartcard}
                  onChange={(e) =>
                    setSmartcard(sanitizeTvBillersInput(e.target.value, selectedTvProvider))
                  }
                />
              </div>
              <button
                type="button"
                className="btn btn-outline-primary rounded-4 px-3"
                onClick={handleVerifyTv}
                disabled={verifyingTv || !isValidTvBillers(smartcard, selectedTvProvider)}
              >
                {verifyingTv ? <Spinner animation="border" size="sm" /> : 'Verify'}
              </button>
            </div>
            {tvVerifyError ? (
              <p className="small text-danger mb-0 mt-1">{tvVerifyError}</p>
            ) : null}
          </div>

          {tvVerification && (
            <Alert variant="info" className="mb-3">
              <strong>{tvVerification.customer_name || 'Customer'}</strong>
              {tvVerification.customer_number ? ` · ${tvVerification.customer_number}` : ''}
              {tvVerification.current_bouquet ? ` · ${tvVerification.current_bouquet}` : ''}
              {tvVerification.due_date ? ` · Due ${tvVerification.due_date}` : ''}
              {tvVerification.renewal_amount ? ` · Renewal ${currency}${tvVerification.renewal_amount.toLocaleString()}` : ''}
            </Alert>
          )}

          <div className="utility-toggle mb-3 p-1 rounded-4 d-flex" style={{ background: 'rgba(81, 67, 217, 0.08)' }}>
            <button
              type="button"
              className={`utility-toggle-btn flex-fill border-0 rounded-3 py-2 ${tvMode === 'renew' ? 'bg-white shadow-sm text-primary fw-bold' : 'bg-transparent text-secondary'}`}
              onClick={() => setTvMode('renew')}
            >
              Renew Current
            </button>
            <button
              type="button"
              className={`utility-toggle-btn flex-fill border-0 rounded-3 py-2 ${tvMode === 'change' ? 'bg-white shadow-sm text-primary fw-bold' : 'bg-transparent text-secondary'}`}
              onClick={() => setTvMode('change')}
            >
              Change Bouquet
            </button>
          </div>

          {tvMode === 'change' && (
            <div className="mb-4">
              <label className="small fw-semibold text-secondary mb-2 d-block">Select Bouquet</label>
              {loadingPlans ? (
                <div className="text-center py-4"><Spinner animation="border" size="sm" /></div>
              ) : (
                <div className="row g-3">
                  {tvPlans.map((plan, index) => (
                    <div key={`${plan.variation_code}-${index}`} className="col-6 col-md-4">
                      <button
                        type="button"
                        onClick={() => setSelectedTvPlan(plan)}
                        className={`utility-plan-card w-100 text-start border rounded-4 p-3 h-100 ${selectedTvPlan === plan ? 'border-primary bg-primary bg-opacity-10' : 'bg-light'}`}
                      >
                        <div className="fw-bold mb-2">{plan.name}</div>
                        <div className="text-primary fw-bold">{currency}{plan.amount.toLocaleString()}</div>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tvMode === 'renew' && tvVerification && (
            <div className="mb-4">
              <label className="small fw-semibold text-secondary mb-2 d-block">Renewal Amount</label>
              {tvVerification.renewal_amount ? (
                <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
                  <span className="fw-bold">{currency}{tvVerification.renewal_amount.toLocaleString()}</span>
                </div>
              ) : (
                <>
                  {loadingPlans ? (
                    <div className="text-center py-3"><Spinner animation="border" size="sm" /></div>
                  ) : tvPlans.length > 0 ? (
                    <div className="mb-3">
                      <p className="small text-muted mb-2">
                         Select your current bouquet or enter the amount manually.
                      </p>
                      <div className="row g-2">
                        {tvPlans.map((plan, index) => {
                          const isSelected = Number(tvRenewAmount) === plan.amount;
                          return (
                            <div key={`${plan.variation_code}-${index}`} className="col-6 col-md-4">
                              <button
                                type="button"
                                onClick={() => setTvRenewAmount(String(plan.amount))}
                                className={`utility-plan-card w-100 text-start border rounded-4 p-3 h-100 ${isSelected ? 'border-primary bg-primary bg-opacity-10' : 'bg-light'}`}
                              >
                                <div className="fw-bold mb-1 small">{plan.name}</div>
                                <div className="text-primary fw-bold">{currency}{plan.amount.toLocaleString()}</div>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                  <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
                    <span className="fw-bold me-2">{currency}</span>
                    <input
                      type="number"
                      className="form-control border-0 bg-transparent shadow-none fw-bold"
                      placeholder="Enter renewal amount"
                      value={tvRenewAmount}
                      onChange={(e) => setTvRenewAmount(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'electricity' && (
        <>
          <div className="mb-4">
            <label className="small fw-semibold text-secondary mb-2 d-block">Electricity Provider</label>
            <Dropdown
              className="w-100"
              onSelect={(key) => setSelectedElectricityProvider(key || '')}
            >
              <Dropdown.Toggle
                variant="light"
                id="electricity-provider-select"
                className="utility-input-box utility-disco-toggle w-100 border-0 rounded-4 bg-light d-flex align-items-center px-3 text-start shadow-none"
                aria-label="Electricity provider"
              >
                {selectedElectricity?.image ? (
                  <img
                    src={selectedElectricity.image}
                    alt=""
                    className="utility-provider-logo me-2"
                  />
                ) : null}
                <span className="flex-grow-1 text-body fw-semibold text-truncate">
                  {selectedElectricity?.label || 'Select provider'}
                </span>
              </Dropdown.Toggle>
              <Dropdown.Menu className="utility-disco-menu w-100 shadow border-0 py-2">
                {electricityProviders.map((p) => (
                  <Dropdown.Item
                    key={p.name}
                    eventKey={p.name}
                    active={selectedElectricityProvider === p.name}
                    className="d-flex align-items-center gap-2 py-2"
                  >
                    {p.image ? (
                      <img src={p.image} alt="" className="utility-provider-logo" />
                    ) : null}
                    <span className="text-wrap">{p.label}</span>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown>
          </div>

          <div className="utility-toggle mb-3 p-1 rounded-4 d-flex" style={{ background: 'rgba(81, 67, 217, 0.08)' }}>
            <button
              type="button"
              className={`utility-toggle-btn flex-fill border-0 rounded-3 py-2 ${meterType === 'prepaid' ? 'bg-white shadow-sm text-primary fw-bold' : 'bg-transparent text-secondary'}`}
              onClick={() => setMeterType('prepaid')}
            >
              Prepaid
            </button>
            <button
              type="button"
              className={`utility-toggle-btn flex-fill border-0 rounded-3 py-2 ${meterType === 'postpaid' ? 'bg-white shadow-sm text-primary fw-bold' : 'bg-transparent text-secondary'}`}
              onClick={() => setMeterType('postpaid')}
            >
              Postpaid
            </button>
          </div>

          <div className="mb-3">
            <label className="small fw-semibold text-secondary mb-2 d-block">Meter Number</label>
            <div className="d-flex gap-2">
              <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light flex-grow-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={meterLimits.max}
                  className="form-control border-0 bg-transparent shadow-none"
                  placeholder="Enter meter number"
                  value={meterNumber}
                  onChange={(e) =>
                    setMeterNumber(sanitizeMeterInput(e.target.value, selectedElectricityProvider))
                  }
                />
              </div>
              <button
                type="button"
                className="btn btn-outline-primary rounded-4 px-3"
                onClick={handleVerifyElectricity}
                disabled={
                  verifyingElectricity ||
                  !isValidMeterNumber(meterNumber, selectedElectricityProvider)
                }
              >
                {verifyingElectricity ? <Spinner animation="border" size="sm" /> : 'Verify'}
              </button>
            </div>
            {electricityVerifyError ? (
              <p className="small text-danger mb-0 mt-1">{electricityVerifyError}</p>
            ) : null}
          </div>

          {electricityVerification && (
            <Alert variant="info" className="mb-3">
              <strong>{electricityVerification.customer_name || 'Customer'}</strong>
              {electricityVerification.customer_address ? ` · ${electricityVerification.customer_address}` : ''}
            </Alert>
          )}

          <div className="mb-4">
            <label className="small fw-semibold text-secondary mb-2 d-block">Amount</label>
            <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
              <span className="fw-bold me-2">{currency}</span>
              <input
                type="number"
                className="form-control border-0 bg-transparent shadow-none fw-bold"
                placeholder="0.00"
                value={electricityAmount}
                onChange={(e) => setElectricityAmount(e.target.value)}
                readOnly={meterType === 'postpaid'}
              />
            </div>
            {meterType === 'prepaid' && electricityVerification?.minimum_amount ? (
              <p className="small text-muted mt-2 mb-0">
                Minimum: {currency}{electricityVerification.minimum_amount.toLocaleString()}
              </p>
            ) : null}
          </div>

          <div className="mb-4">
            <label className="small fw-semibold text-secondary mb-2 d-block">Phone Number (optional)</label>
            <div className="utility-input-box d-flex align-items-center px-3 rounded-4 bg-light">
              <BsPerson className="text-secondary me-2" />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={13}
                className="form-control border-0 bg-transparent shadow-none"
                placeholder={profile?.phone_number ? `Uses ${profile.phone_number} if blank` : 'Uses account phone if blank'}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(sanitizeUtilityPhoneInput(e.target.value))}
              />
            </div>
          </div>
        </>
      )}

      {purchaseError ? (
        <Alert variant="danger" className="mb-3" onClose={() => setPurchaseError(null)} dismissible>
          <strong>Purchase failed.</strong> {purchaseError}
        </Alert>
      ) : null}

      <div className="utility-footer-cta pt-2">
        <button
          type="button"
          className="btn btn-primary w-100 py-3 rounded-4 fw-bold"
          onClick={handlePurchase}
          disabled={loading || !canPurchase}
        >
          {loading ? <Spinner animation="border" size="sm" /> : purchaseLabel}
        </button>
      </div>

      <style jsx>{`
        .utility-wallet-icon { width: 48px; height: 48px; }
        :global(.utility-provider-logo) { width: 36px; height: 36px; border-radius: 50%; object-fit: contain; flex-shrink: 0; background: #fff; }
        .utility-input-box { min-height: 56px; }
        :global(.utility-disco-toggle)::after { margin-left: 0.5rem; }
        :global(.utility-disco-menu) { max-height: 320px; overflow-y: auto; }
        .utility-plan-card { transition: border-color 0.15s ease, background 0.15s ease; }
        .utility-surface-card {
          background: var(--bs-tertiary-bg, #fff);
          color: var(--bs-body-color);
          border-color: var(--bs-border-color, rgba(0, 0, 0, 0.1));
        }
        :global([data-bs-theme='dark'] .utility-surface-card) {
          background: rgba(255, 255, 255, 0.06);
          border-color: rgba(255, 255, 255, 0.1);
          box-shadow: none;
        }
        .utility-purchase-scroll {
          max-height: calc(100dvh - 180px);
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          padding-bottom: 24px;
        }
        @media (max-width: 767.98px) {
          .utility-footer-cta {
            position: sticky;
            bottom: 0;
            background: var(--bs-body-bg, #fff);
            padding-bottom: env(safe-area-inset-bottom);
            z-index: 10;
          }
        }
      `}</style>
      <PinModal />
    </div>
  );
};

export default UtilityPurchase;
