/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { trackEvent } from './analytics'

export type Language = 'en' | 'fr' | 'zh-CN' | 'zh-TW'

export const SUPPORTED_LANGUAGES: readonly Language[] = ['en', 'fr', 'zh-CN', 'zh-TW'] as const

export interface DetectLanguageOptions {
  savedLanguage?: string | null
  languages?: readonly string[]
  language?: string | null
}

const isSupportedLanguage = (value: string | null | undefined): value is Language => {
  return !!value && (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

const matchLanguageTag = (tag: string): Language | null => {
  const normalized = tag.trim().toLowerCase().replace(/_/g, '-')
  if (!normalized) return null

  if (
    normalized === 'zh-tw' ||
    normalized.startsWith('zh-tw-') ||
    normalized === 'zh-hk' ||
    normalized.startsWith('zh-hk-') ||
    normalized === 'zh-mo' ||
    normalized.startsWith('zh-mo-') ||
    normalized === 'zh-hant' ||
    normalized.startsWith('zh-hant-')
  ) {
    return 'zh-TW'
  }

  if (
    normalized === 'zh-cn' ||
    normalized.startsWith('zh-cn-') ||
    normalized === 'zh-sg' ||
    normalized.startsWith('zh-sg-') ||
    normalized === 'zh-hans' ||
    normalized.startsWith('zh-hans-')
  ) {
    return 'zh-CN'
  }

  if (normalized === 'fr' || normalized.startsWith('fr-')) {
    return 'fr'
  }

  if (normalized === 'en' || normalized.startsWith('en-')) {
    return 'en'
  }

  return null
}

const readSavedLanguage = (): string | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem('app_language')
  } catch {
    return null
  }
}

export const detectInitialLanguage = (options?: DetectLanguageOptions): Language => {
  const savedLanguage =
    options && 'savedLanguage' in options ? options.savedLanguage : readSavedLanguage()

  if (isSupportedLanguage(savedLanguage)) {
    return savedLanguage
  }

  const browserLanguages =
    options && 'languages' in options
      ? options.languages
      : typeof navigator !== 'undefined'
        ? navigator.languages
        : undefined

  if (browserLanguages && browserLanguages.length > 0) {
    for (const tag of browserLanguages) {
      const matched = matchLanguageTag(tag)
      if (matched) return matched
    }
  }

  const primaryLanguage =
    options && 'language' in options
      ? options.language
      : typeof navigator !== 'undefined'
        ? navigator.language
        : undefined

  if (primaryLanguage) {
    const matched = matchLanguageTag(primaryLanguage)
    if (matched) return matched
  }

  return 'en'
}

type Translations = Record<string, string>

export const dictionaries: Record<Language, Translations> = {
  en: {
    appTitle: 'QQQ Backtester',
    // Config Panel
    profiles: 'Profiles',
    addProfile: 'Add Profile',
    autoGenerate: 'Auto Generate Combinations',
    confirmAutoGenerate:
      'This will auto-generated combinations profiles based on seed profile. Continue?',
    copyPrefix: 'Copy- ',
    copyProfile: 'Copy Profile',
    deleteProfile: 'Delete Profile',
    editProfile: 'Edit Profile',
    details: 'Details',
    generate: 'Generate',
    runComparison: 'Run Comparison',
    backtestWindow: 'Backtest Window',
    startMonth: 'Start Month',
    endMonth: 'End Month',
    availableDataWindow: 'Available Data',
    profileName: 'Profile Name',
    chartColor: 'Chart Color',
    strategy: 'Patrimony Strategy',
    initialCapital: 'Initial Capital',
    cashYield: 'Cash Yield (Annual %)',
    recurringInv: 'Recurring Inv.',
    amount: 'Amount',
    freq: 'Freq',
    monthly: 'Monthly',
    quarterly: 'Quarterly',
    yearly: 'Yearly',
    contributionMonth: 'Contribution Month',
    month_jan: 'January',
    month_feb: 'February',
    month_mar: 'March',
    month_apr: 'April',
    month_may: 'May',
    month_jun: 'June',
    month_jul: 'July',
    month_aug: 'August',
    month_sep: 'September',
    month_oct: 'October',
    month_nov: 'November',
    month_dec: 'December',
    targetAllocation: 'Portfolio Allocation (Target)',
    contributionAllocation: 'Contribution Allocation',
    cash: 'Cash',
    dcaCash: 'DCA Cash',
    // Strategies
    strat_noRebalance: 'No Rebalancing',
    strat_rebalance: 'Yearly Rebalancing',
    strat_smart: 'Smart Adjust',
    strat_flex1: 'Flex Rebalance (Defensive)',
    strat_flex2: 'Flex Rebalance (Aggressive)',
    // Leverage
    stockPledge: 'Asset Pledge',
    loanRate: 'Loan Rate %',
    maxLtv: 'Liquidation LTV %',
    maintMargin: 'Maint. Margin',
    pledgeRatioQQQ: 'QQQ Pledge Ratio (0-1)',
    pledgeRatioQLD: 'QLD Pledge Ratio (0-1)',
    pledgeRatioCash: 'Cash Pledge Ratio (0-1)',
    annualCashOut: 'Annual Cash Out',
    percentOfQqq: '% of Total Portfolio',
    fixedAmount: 'Fixed $',
    inflationRate: 'Inflation Rate %',
    leverageWarning:
      '*Collateral = Sum(Asset * Ratio). Liquidation if Debt > Max LTV of this Collateral.',
    config_expenseAmount: 'Annual Expense Amount ($)',
    spending_buffer: 'Living Expenses & Buffer',
    config_coverageYears: 'Cash Coverage (Years)',
    interestType: 'Interest Payment',
    interestMonthly: 'Pay Monthly (Cash)',
    interestMaturity: 'At Maturity (Simple)',
    interestCapitalized: 'Capitalize (Compound)',
    riskSafe: 'Conservative',
    riskModerate: 'Standard',
    riskAggressive: 'Aggressive',
    riskCritical: 'Critical',
    ltvNote: 'LTV and Maintenance Ratio are inverses. Lower LTV = Higher Safety Buffer.',
    ltvBasis: 'LTV Basis',
    ltvTotalAssets: 'Total Assets',
    ltvCollateral: 'Collateral Value',
    // Dashboard
    simulationResults: 'Simulation Results',
    comparingPerformance: 'Comparing performance across',
    bestBalance: 'Best Final Balance',
    bestCagr: 'Best CAGR (TWR)',
    bestIrr: 'Best IRR',
    perspective_return: 'Absolute Return Perspective',
    perspective_risk: 'Risk & Drawdown Perspective',
    perspective_ratio: 'Risk-Reward Ratio Perspective',
    lowestDrawdown: 'Lowest Max Drawdown',
    bestSharpe: 'Best Sharpe Ratio',
    realValue: 'Purchasing Power (Real Value)',
    maxRecoveryTime: 'Max Recovery Time',
    calmarRatio: 'Calmar Ratio',
    worstYear: 'Worst Year Return',
    atInflation: 'at {rate}% inflation',
    painIndex: 'Pain Index (Ulcer)',
    recoveryMonths: 'months',
    bankruptcyAlert: 'Bankruptcy Alert',
    bankruptcyDescLtv:
      'The following strategies failed adequacy checks (Debt > Max LTV) and were liquidated:',
    bankruptcyDescNegativeCash:
      'The following strategies ran out of cash (negative cash balance) and were liquidated:',
    bankruptcyDescNegativeShares:
      'The following strategies had insufficient holdings in an asset to cover withdrawals and were liquidated:',
    bankruptcyDescMixed: 'The following strategies failed solvency checks and were liquidated:',
    bankruptcyReasonLtv: 'LTV exceeded',
    bankruptcyReasonNegativeCash: 'Negative cash',
    bankruptcyReasonNegativeShares: 'Negative shares',
    portfolioGrowth: 'Portfolio Growth (Account Net Equity)',
    historicalDrawdown: 'Historical Drawdown',
    cashAllocationAnalysis: 'Cash Allocation Analysis',
    cashAnalysisDesc: 'Visualizing cash drag (left axis) vs absolute cash amount (right axis).',
    equityPct: 'Equity %',
    cashPct: 'Cash %',
    cashAmount: 'Cash Amount',
    perfComparison: 'Performance Comparison',
    ltvChartTitle: 'LTV / Risk Tracking',
    ltvChartDesc:
      'Tracks the Loan-to-Value (LTV) ratio over time. Higher LTV increases liquidation risk.',
    betaChartTitle: 'Portfolio Beta (Risk Exposure)',
    betaChartDesc:
      'Weighted average Beta (QQQ=1, QLD=2, Cash=0) relative to Net Equity. Beta > 1 implies leverage.',
    col_strategy: 'Strategy',
    col_balance: 'Balance',
    col_cagr: 'CAGR (TWR)',
    col_irr: 'IRR (MWR)',
    col_maxDD: 'Max DD',
    col_sharpe: 'Sharpe',
    col_calmar: 'Calmar',
    col_pain: 'Pain',
    // Reports
    viewDetails: 'View Details',
    reportTitle: 'Financial Reports',
    tabJournal: 'Monthly Journal',
    tabBalanceSheet: 'Balance Sheet (Semi-Annual)',
    date: 'Date',
    event: 'Event',
    netCashFlow: 'Net Cash Flow',
    assets: 'Assets',
    liabilities: 'Liabilities',
    equity: 'Equity (Net Worth)',
    totalAssets: 'Total Assets',
    loanPrincipal: 'Loan Principal',
    accruedInterest: 'Accrued Interest',
    totalDebt: 'Total Debt',
    marginLtv: 'LTV %',
    close: 'Close',
    shares: 'Shares',
    price: 'Price',
    // Math Models
    math_title: 'Performance Math Models',
    math_cagr: 'CAGR (TWR)',
    math_cagr_expl:
      'Compound annual growth of the strategy itself, measured on Unit NAV from the first funded month. Earlier versions used the account balance, so new contributions looked like profit and runs with regular investing showed a higher figure. (Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)',
    math_cagr_formula: 'CAGR = (End NAV / Start NAV)^(1/years) - 1',
    math_irr: 'IRR',
    math_irr_expl:
      'Internal Rate of Return. The discount rate that makes the net present value (NPV) of all cash flows equal to zero. Solved via Newton-Raphson method.',
    math_irr_formula: 'NPV = Σ (CashFlow_t / (1 + IRR)^t) = 0',
    math_dd: 'Max Drawdown',
    math_dd_expl:
      'The largest loss from a peak to a later trough. (Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)',
    math_dd_formula: 'MaxDD = (Peak NAV - Trough NAV) / Peak NAV',
    math_sharpe: 'Sharpe Ratio',
    math_sharpe_expl:
      'Risk-adjusted return: excess return per unit of volatility, from monthly Unit NAV returns. Returns 0 when monthly volatility is practically zero (σ ≤ 1e-9), as with pure cash. (Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)',
    math_sharpe_formula: 'Sharpe = (Rp - Rf) / σp',
    math_calmar: 'Calmar Ratio (TWR)',
    math_calmar_expl:
      'Return relative to drawdown risk. Return and drawdown both use Unit NAV, so they stay comparable. (Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)',
    math_calmar_formula: 'Calmar = CAGR (TWR) / Max Drawdown (TWR)',
    math_pain: 'Pain Index (Ulcer)',
    math_pain_expl:
      "Measures the depth and duration of drawdowns. Unlike Max Drawdown, which is a single point, the Pain Index captures the 'cumulative stress' of being in a drawdown. (Based on Unit NAV, TWR; excludes deposits, withdrawals and loan principal, but includes loan interest and leverage effects.)",
    math_pain_formula: 'Pain Index = Sqrt( Σ(Drawdown_t^2) / n )',
    // Misc
    done: 'Done',
    dataRange: 'Data Range',
    appDesc:
      'Simulates various QQQ (Nasdaq 100) and QLD (2x Leverage) strategies. Create multiple profiles to compare different allocations and patrimony strategies.',
    exportData: 'Export All',
    importData: 'Import All',
    downloadReport: 'Download Professional Report',
    reportGeneratedBy: 'Report generated by Strategy Backtester',
    strategyAnalysis: 'Strategy Performance Analysis',
    executiveSummary: 'Executive Summary',
    visualAnalysis: 'Visual Performance Analysis',
    aiAnalysisNote: 'AI-Analysis Segment: The following data is structured for AI parsing.',
    legalDisclaimer:
      'Disclaimer: This report is for simulation purposes only. Past performance does not guarantee future results.',
    dragToZoom: 'Drag to Zoom region',
    resetZoom: 'Reset Zoom',
    selectionMode: 'Selection Mode',
    selectionModeActive: 'Precision Zoom Active',
    showBenchmark: 'Show Benchmarks (QQQ & QLD)',
    calculating: 'Calculating...',
    calculationDesc: 'Running simulation for 400+ combinations',
    largeSetWarning: 'Displaying Top 10 + Bottom 5 strategies for optimal performance.',
    clearAll: 'Clear All Profiles',
    confirmClearAll: 'Are you sure you want to delete ALL profiles? This action cannot be undone.',
    liveMonitor: 'Market',
    backtestView: 'Backtest',
    liveMonitorTitle: 'QQQ Liquidity & Risk Monitor',
    connectingMonitor: 'Connecting to secure signal...',
    monitorDisclaimer:
      'Experimental capital risk exposure and liquidity signals. Not a real-time trading signal. Not investment advice.',
    collapseSidebar: 'Collapse Sidebar',
    openSidebar: 'Open Sidebar',
    zoomed: 'Zoomed',
    bankrupt: 'Bankrupt',
    refresh: 'Refresh',
    openInNewTab: 'Open in new tab',
    initAlloc: 'Initial',
    dcaAlloc: 'DCA',
    finalEquity: 'Final Equity',
    finalCash: 'Final Cash',
    finalDebt: 'Final Debt',
    finalLtv: 'Final LTV',
    noProfilesHint:
      'Create a strategy profile to start backtesting historical QQQ and QLD performance.',
    readyToRunHint: 'Adjust parameters on the left and run comparison to update analytics.',
    riskFirstSubtitle:
      'Stress-testing survival and drawdown resilience. Past returns do not predict future performance.',
    solvencyTitle: 'Solvency & Survival Check',
    solvencyAllSurvived: 'All tested strategies survived historical stress without liquidation.',
    solvencySurvivedCount: 'Survived',
    solvencyLiquidatedCount: 'Liquidated',
    worstDrawdownAcrossAll: 'Deepest Drawdown',
    longestUnderwater: 'Longest Recovery',
    peakLtvObserved: 'Peak LTV',
    peakBetaObserved: 'Peak Beta',
    statusSurvived: 'Survived',
    col_status: 'Status',
    col_recovery: 'Recovery',
    col_worstYear: 'Worst Yr',
    sectionRiskDiagnostics: 'Risk & Stress Diagnostics',
    sectionHistoricalReference: 'Historical Return Reference',
    historicalReferenceNote:
      'For historical path verification only. Past returns do not predict future results.',
    // Unit NAV (TWR) vs account cash flows
    twrRiskSectionNote:
      'Based on Unit NAV (TWR): deposits, withdrawals and loan principal do not count as gains or losses; loan interest and leverage effects do.',
    twrRatioSectionNote:
      'Based on Unit NAV (TWR): both return and risk exclude external cash flows.',
    tableBasisLegend:
      'Left of the divider: Unit NAV (TWR), the strategy itself. Right: account cash flows (IRR, $), what you actually earned.',
    drawdownBasisSubtitle:
      'Based on Unit NAV (TWR). Deposits do not hide losses and withdrawals do not create them.',
    annualReturnsBasisSubtitle: 'Calendar-year returns based on Unit NAV (TWR).',
    growthModeEquity: 'Account Equity ($)',
    growthModeUnitNav: 'Unit NAV (TWR)',
    portfolioGrowthUnitNav: 'Portfolio Growth (Unit NAV · TWR)',
    unitNavLabel: 'Unit NAV',
    cagrBasisChangeNotice:
      'CAGR is now based on Unit NAV (TWR). With regular contributions it is usually lower than before, because the old figure counted newly added money as profit. Compare it with IRR: CAGR shows how the strategy performed, IRR shows the return on your own money including its timing.',
    solvencyWipeoutAlert: 'Equity Wipeout Warning',
    solvencyWipeoutDesc:
      'No strategy was liquidated, but the following ones lost all original equity at some point and their Unit NAV fell to 0. The current balance does not mean the original investment recovered.',
    solvencyWipeoutSubNotice:
      'These strategies were not liquidated, but their equity was wiped out. The current balance does not mean the original investment recovered:',
    statusNavWipedOut: 'Equity wiped out (Unit NAV = 0)',
    leverageTwrCardHint: 'Amplified by pledge leverage. Also check IRR, final balance and LTV.',
    leverageTwrTableHint:
      'Pledge leverage amplifies CAGR (TWR), Sharpe and Calmar. Read them together with IRR, final balance and LTV.',
    math_twr: 'Unit NAV (TWR)',
    math_twr_expl:
      'Works like a fund share that starts at 1. Deposits, withdrawals and pledged borrowing change the number of units, not the NAV. Price moves, cash interest and loan interest change the NAV. If equity is wiped out, the NAV stays at 0 even if later deposits rebuild the balance.',
    math_twr_formula:
      'NAV_t = NAV_(t-1) × (Equity_t - F_t) / Equity_(t-1), where F_t = C_t - W_t (deposits minus withdrawals, including loan principal paid out)',
    // Monte Carlo
    mc_title: 'Monte Carlo Simulation',
    mc_subtitle:
      'A backtest follows the one market that actually happened. This tries {paths} other possible markets, built by reshuffling stretches of real history, on each profile.',
    mc_years_label: 'Length',
    mc_year_unit: '{n} years',
    mc_run: 'Start simulation',
    mc_cancel: 'Cancel',
    mc_reshuffle: 'Try another set',
    mc_reshuffle_hint: 'Draws a different set of random markets',
    mc_running: 'Simulating…',
    mc_error: 'The simulation could not finish. The backtest above is not affected.',
    mc_retry: 'Try again',
    mc_idle_hint: 'Runs in the background. You can keep using the page.',
    mc_table_caption: 'Monte Carlo results by profile',
    mc_col_plan: 'Profile',
    mc_col_ruin: 'Ruin',
    mc_col_loss: 'Loss',
    mc_col_balance: 'Final balance',
    mc_col_drawdown: 'Deepest drop',
    mc_col_ruin_hint:
      'Liquidated, or not enough left to pay a withdrawal. Below: when the middle half of ruins happens',
    mc_col_loss_hint: 'Balance plus money taken out is less than money put in',
    mc_col_balance_hint: 'Middle result (unlucky 5% to lucky 5%)',
    mc_col_drawdown_hint: 'Middle result, and unlucky 5%; on unit NAV (TWR)',
    mc_chart_title: 'Range of account balances',
    mc_chart_subtitle:
      'Each step up the axis is 10 times more. The band shows where most results fall.',
    mc_year_label: 'Year {n}',
    mc_legend_outer: '5% to 95%',
    mc_legend_inner: '25% to 75%',
    mc_legend_median: 'Middle result',
    mc_legend_invested: 'Money put in',
    mc_tip_p95: 'Lucky (top 5%)',
    mc_tip_p75: 'Good (top 25%)',
    mc_tip_p25: 'Poor (bottom 25%)',
    mc_tip_p5: 'Unlucky (bottom 5%)',
    mc_view_plan: 'Show details for',
    mc_unlucky: 'Unlucky',
    mc_ruin_years: 'Years {from}–{to}',
    mc_ruin_title: 'When and why it is ruined',
    mc_ruin_subtitle:
      'Share of the {paths} markets in which this profile was already ruined by each year.',
    mc_ruin_none: 'This profile was not ruined in any of the {paths} markets.',
    mc_ruin_median: 'Middle ruin',
    mc_ruin_typical: 'Middle half of ruins',
    mc_ruin_count: 'Ruined markets',
    mc_ruin_by_year: 'Ruined by year {n}',
    mc_ruin_reasons: 'Reasons',
    mc_reason_ltv: 'Liquidated',
    mc_reason_ltv_desc: 'The loan grew past your LTV limit',
    mc_reason_cash: 'Not enough cash',
    mc_reason_cash_desc:
      'A withdrawal needed more cash than the account held; it may still have held funds',
    mc_reason_shares: 'Not enough holdings',
    mc_reason_shares_desc:
      'A withdrawal had to sell more QQQ or QLD than the account held; other assets may have remained',
    mc_note:
      'This reshuffles market history since 2000; it is not a forecast. Balances are not adjusted for inflation. Dividends, taxes and fees are not included.',
  },
  fr: {
    appTitle: 'Backtesteur QQQ',
    profiles: 'Profils',
    addProfile: 'Ajouter un profil',
    autoGenerate: 'Générer Combinaisons',
    confirmAutoGenerate:
      'Cela générera automatiquement des combinaisons basées sur le profil seed. Continuer ?',
    copyPrefix: 'Copie- ',
    copyProfile: 'Copier le profil',
    deleteProfile: 'Supprimer le profil',
    editProfile: 'Modifier le profil',
    details: 'Détails',
    generate: 'Générer',
    runComparison: 'Lancer la comparaison',
    backtestWindow: 'Période de backtest',
    startMonth: 'Mois de début',
    endMonth: 'Mois de fin',
    availableDataWindow: 'Données disponibles',
    profileName: 'Nom du profil',
    chartColor: 'Couleur du graphique',
    strategy: 'Stratégie Patrimoniale',
    initialCapital: 'Capital Initial',
    cashYield: 'Rendement Cash (Annuel %)',
    recurringInv: 'Inv. Récurrent',
    amount: 'Montant',
    freq: 'Fréq.',
    monthly: 'Mensuel',
    quarterly: 'Trimestriel',
    yearly: 'Annuel',
    contributionMonth: 'Mois de contribution',
    month_jan: 'Janvier',
    month_feb: 'Février',
    month_mar: 'Mars',
    month_apr: 'Avril',
    month_may: 'Mai',
    month_jun: 'Juin',
    month_jul: 'Juillet',
    month_aug: 'Août',
    month_sep: 'Septembre',
    month_oct: 'Octobre',
    month_nov: 'Novembre',
    month_dec: 'Décembre',
    targetAllocation: 'Allocation Portefeuille (Cible)',
    contributionAllocation: 'Allocation des Contributions',
    cash: 'Cash',
    dcaCash: 'DCA Cash',
    strat_noRebalance: 'Sans Rééquilibrage',
    strat_rebalance: 'Rééquilibrage Annuel',
    strat_smart: 'Ajustement Intelligent',
    strat_flex1: 'Rééquilibrage Flex (Défensif)',
    strat_flex2: 'Rééquilibrage Flex (Agressif)',
    stockPledge: 'Nantissement',
    loanRate: "Taux d'emprunt %",
    maxLtv: 'LTV Liquidation %',
    maintMargin: 'Marge Maint.',
    pledgeRatioQQQ: 'Ratio Nantissement QQQ (0-1)',
    pledgeRatioQLD: 'Ratio Nantissement QLD (0-1)',
    pledgeRatioCash: 'Ratio Nantissement Cash (0-1)',
    annualCashOut: 'Retrait Cash Annuel',
    percentOfQqq: '% du Portefeuille Total',
    fixedAmount: 'Fixe $',
    inflationRate: "Taux d'inflation %",
    leverageWarning:
      '*Collatéral = Somme(Actif * Ratio). Faillite si Dette > LTV Max du Collatéral.',
    config_expenseAmount: 'Montant des dépenses annuelles ($)',
    spending_buffer: 'Dépenses et réserve',
    config_coverageYears: 'Couverture Cash (Années)',
    interestType: 'Paiement des intérêts',
    interestMonthly: 'Mensuel (Cash)',
    interestMaturity: "À l'échéance (Simple)",
    interestCapitalized: 'Capitalisé (Composé)',
    riskSafe: 'Prudent',
    riskModerate: 'Standard',
    riskAggressive: 'Agressif',
    riskCritical: 'Critique',
    ltvNote: 'LTV et Marge de Maintien sont inverses. LTV plus bas = Meilleure sécurité.',
    ltvBasis: 'Base de calcul LTV',
    ltvTotalAssets: 'Actif Total',
    ltvCollateral: 'Valeur Nantie',
    simulationResults: 'Résultats de Simulation',
    comparingPerformance: 'Comparaison des performances de',
    bestBalance: 'Meilleur Solde Final',
    bestCagr: 'Meilleur CAGR (TWR)',
    bestIrr: 'Meilleur TRI',
    perspective_return: 'Perspective de Rendement Absolu',
    perspective_risk: 'Perspective de Risque et Drawdown',
    perspective_ratio: 'Perspective de Ratio Risque-Rendement',
    lowestDrawdown: 'Drawdown le plus faible',
    bestSharpe: 'Meilleur Ratio Sharpe',
    realValue: "Pouvoir d'Achat (Valeur Réelle)",
    maxRecoveryTime: 'Temps de Récupération Max',
    calmarRatio: 'Ratio de Calmar',
    worstYear: 'Pire performance annuelle',
    atInflation: "à {rate}% d'inflation",
    painIndex: 'Indice de Douleur (Ulcer)',
    recoveryMonths: 'mois',
    bankruptcyAlert: 'Alerte Faillite',
    bankruptcyDescLtv:
      'Les stratégies suivantes ont dépassé le LTV maximal (Dette > LTV Max) et ont été liquidées :',
    bankruptcyDescNegativeCash:
      'Les stratégies suivantes ont épuisé leurs liquidités (solde cash négatif) et ont été liquidées :',
    bankruptcyDescNegativeShares:
      'Les stratégies suivantes disposaient de positions insuffisantes sur un actif pour couvrir les retraits et ont été liquidées :',
    bankruptcyDescMixed:
      'Les stratégies suivantes ont échoué aux contrôles de solvabilité et ont été liquidées :',
    bankruptcyReasonLtv: 'LTV dépassé',
    bankruptcyReasonNegativeCash: 'Cash négatif',
    bankruptcyReasonNegativeShares: 'Parts négatives',
    portfolioGrowth: 'Croissance du Portefeuille (Actif Net du Compte)',
    historicalDrawdown: 'Drawdown historique',
    cashAllocationAnalysis: 'Analyse Allocation Cash',
    cashAnalysisDesc: 'Visualisation du cash drag (axe gauche) vs montant absolu (axe droit).',
    equityPct: '% Actions',
    cashPct: '% Cash',
    cashAmount: 'Montant Cash',
    perfComparison: 'Tableau de Performance',
    ltvChartTitle: 'Suivi LTV / Risque',
    ltvChartDesc:
      'Suit le ratio Loan-to-Value (LTV) au fil du temps. Un LTV élevé augmente le risque de liquidation.',
    betaChartTitle: 'Beta du Portefeuille (Exposition au Risque)',
    betaChartDesc:
      "Beta pondéré moyen (QQQ=1, QLD=2, Cash=0) par rapport à l'actif net. Beta > 1 implique un effet de levier.",
    col_strategy: 'Stratégie',
    col_balance: 'Solde',
    col_cagr: 'CAGR (TWR)',
    col_irr: 'TRI (MWR)',
    col_maxDD: 'Max DD',
    col_sharpe: 'Sharpe',
    col_calmar: 'Calmar',
    col_pain: 'Douleur',
    // Reports
    viewDetails: 'Détails',
    reportTitle: 'Rapports Financiers',
    tabJournal: 'Journal Mensuel',
    tabBalanceSheet: 'Bilan (Semestriel)',
    date: 'Date',
    event: 'Événement',
    netCashFlow: 'Flux Net',
    assets: 'Actifs',
    liabilities: 'Passifs',
    equity: 'Capitaux Propres',
    totalAssets: 'Total Actifs',
    loanPrincipal: 'Principal du prêt',
    accruedInterest: 'Intérêts courus',
    totalDebt: 'Dette Totale',
    marginLtv: 'LTV %',
    close: 'Fermer',
    shares: 'Parts',
    price: 'Prix',
    // Math Models
    math_title: 'Modèles Mathématiques',
    math_cagr: 'CAGR (TWR)',
    math_cagr_expl:
      "Croissance annuelle composée de la stratégie elle-même, mesurée sur la valeur liquidative depuis le premier mois investi. Les versions précédentes utilisaient le solde du compte : les nouveaux versements passaient pour des gains et le chiffre était plus élevé en cas d'investissement régulier. (Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)",
    math_cagr_formula: 'CAGR = (VL Fin / VL Début)^(1/années) - 1',
    math_irr: 'TRI',
    math_irr_expl:
      "Taux de Rentabilité Interne. Le taux d'actualisation qui rend la VAN de tous les flux de trésorerie nulle. Résolu via Newton-Raphson.",
    math_irr_formula: 'VAN = Σ (Flux_t / (1 + TRI)^t) = 0',
    math_dd: 'Drawdown Max',
    math_dd_expl:
      "La perte maximale observée d'un sommet à un creux ultérieur. (Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)",
    math_dd_formula: 'MaxDD = (VL Sommet - VL Creux) / VL Sommet',
    math_sharpe: 'Ratio de Sharpe',
    math_sharpe_expl:
      'Rendement ajusté au risque : rendement excédentaire par unité de volatilité, à partir des rendements mensuels de la valeur liquidative. Vaut 0 quand la volatilité mensuelle est quasi nulle (σ ≤ 1e-9), par exemple en cash pur. (Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)',
    math_sharpe_formula: 'Sharpe = (Rp - Rf) / σp',
    math_calmar: 'Ratio de Calmar (TWR)',
    math_calmar_expl:
      'Rendement rapporté au risque de baisse. Le rendement et le drawdown utilisent tous deux la valeur liquidative et restent donc comparables. (Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)',
    math_calmar_formula: 'Calmar = CAGR (TWR) / Drawdown Max (TWR)',
    math_pain: 'Indice de Douleur (Ulcer Index)',
    math_pain_expl:
      "Mesure la profondeur et la durée des baisses. Contrairement au Drawdown Max, l'Indice de Douleur capture le 'stress cumulatif'. (Calculé sur la valeur liquidative, TWR, hors versements, retraits et capital emprunté, mais intérêts du prêt et effet de levier compris.)",
    math_pain_formula: 'Pain Index = Sqrt( Σ(Baisse_t^2) / n )',
    done: 'Terminé',
    dataRange: 'Plage de données',
    appDesc:
      'Simule diverses stratégies QQQ (Nasdaq 100) et QLD (Levier 2x). Créez plusieurs profils pour comparer différentes allocations.',
    exportData: 'Exporter tout',
    importData: 'Importer tout',
    downloadReport: 'Télécharger le rapport professionnel',
    reportGeneratedBy: 'Rapport généré par le backtesteur de stratégie',
    strategyAnalysis: 'Analyse de performance de la stratégie',
    executiveSummary: 'Résumé exécutif',
    visualAnalysis: 'Analyse visuelle de performance',
    aiAnalysisNote:
      "Segment d'analyse IA : Les données suivantes sont structurées pour l'analyse par IA.",
    legalDisclaimer:
      'Avertissement : Ce rapport est fourni à des fins de simulation uniquement. Les performances passées ne garantissent pas les résultats futurs.',
    dragToZoom: 'Faites glisser pour zoomer',
    resetZoom: 'Réinitialiser le zoom',
    selectionMode: 'Mode Sélection',
    selectionModeActive: 'Zoom de Précision Actif',
    showBenchmark: 'Afficher les benchmarks (QQQ & QLD)',
    calculating: 'Calcul en cours...',
    calculationDesc: 'Simulation de plus de 400 combinaisons',
    largeSetWarning:
      'Affichage des 10 meilleurs + 5 moins bons profils pour des performances optimales.',
    clearAll: 'Effacer tous les profils',
    confirmClearAll:
      'Êtes-vous sûr de vouloir supprimer TOUS les profils ? Cette action est irréversible.',
    liveMonitor: 'Marché',
    backtestView: 'Backtest',
    liveMonitorTitle: 'Moniteur de liquidité QQQ',
    connectingMonitor: 'Connexion au signal sécurisé...',
    monitorDisclaimer:
      'Signaux expérimentaux d’exposition au risque et de liquidité. Pas un signal de trading en temps réel. Pas un conseil en investissement.',
    collapseSidebar: 'Réduire le panneau',
    openSidebar: 'Ouvrir le panneau',
    zoomed: 'Zoom actif',
    bankrupt: 'Liquidé',
    refresh: 'Actualiser',
    openInNewTab: 'Ouvrir dans un nouvel onglet',
    initAlloc: 'Initial',
    dcaAlloc: 'DCA',
    finalEquity: 'Actif net final',
    finalCash: 'Cash final',
    finalDebt: 'Dette finale',
    finalLtv: 'LTV final',
    noProfilesHint: 'Créez un profil de stratégie pour lancer le backtest QQQ et QLD.',
    readyToRunHint:
      'Ajustez les paramètres puis lancez la comparaison pour actualiser les résultats.',
    riskFirstSubtitle:
      'Tests de survie et de résistance aux drawdowns. Les performances passées ne préjugent pas du futur.',
    solvencyTitle: 'Contrôle de Solvabilité & Survie',
    solvencyAllSurvived: 'Toutes les stratégies testées ont survécu sans liquidation.',
    solvencySurvivedCount: 'Survivantes',
    solvencyLiquidatedCount: 'Liquidées',
    worstDrawdownAcrossAll: 'Drawdown maximal',
    longestUnderwater: 'Récupération max.',
    peakLtvObserved: 'Pic LTV',
    peakBetaObserved: 'Pic Beta',
    statusSurvived: 'Survécu',
    col_status: 'Statut',
    col_recovery: 'Récupération',
    col_worstYear: 'Pire Année',
    sectionRiskDiagnostics: 'Diagnostics de Risque et Stress',
    sectionHistoricalReference: 'Référence de Rendement Historique',
    historicalReferenceNote:
      'Vérification de trajectoire historique uniquement. Les rendements passés ne préjugent pas du futur.',
    // Unit NAV (TWR) vs account cash flows
    twrRiskSectionNote:
      'Basé sur la valeur liquidative (TWR) : versements, retraits et capital emprunté ne comptent ni comme gains ni comme pertes ; les intérêts du prêt et l’effet de levier, si.',
    twrRatioSectionNote:
      'Basé sur la valeur liquidative (TWR) : rendement et risque excluent les flux externes.',
    tableBasisLegend:
      'À gauche du séparateur : valeur liquidative (TWR), la stratégie elle-même. À droite : flux du compte (TRI, $), ce que vous avez réellement gagné.',
    drawdownBasisSubtitle:
      'Basé sur la valeur liquidative (TWR). Les versements ne masquent pas les pertes et les retraits n’en créent pas.',
    annualReturnsBasisSubtitle:
      'Rendements par année civile, basés sur la valeur liquidative (TWR).',
    growthModeEquity: 'Actif net du compte ($)',
    growthModeUnitNav: 'Valeur liquidative (TWR)',
    portfolioGrowthUnitNav: 'Croissance du Portefeuille (Valeur Liquidative · TWR)',
    unitNavLabel: 'Valeur liquidative',
    cagrBasisChangeNotice:
      'Le CAGR est désormais calculé sur la valeur liquidative (TWR). Avec des versements réguliers, il est généralement plus bas qu’avant, car l’ancien chiffre comptait l’argent ajouté comme un gain. Comparez-le au TRI : le CAGR montre la performance de la stratégie, le TRI celle de votre argent selon ses dates d’entrée et de sortie.',
    solvencyWipeoutAlert: 'Alerte : fonds propres épuisés',
    solvencyWipeoutDesc:
      'Aucune stratégie n’a été liquidée, mais les suivantes ont perdu tous leurs fonds propres initiaux à un moment donné et leur valeur liquidative est tombée à 0. Le solde actuel ne signifie pas que l’investissement initial a été récupéré.',
    solvencyWipeoutSubNotice:
      'Ces stratégies n’ont pas été liquidées, mais leurs fonds propres ont été épuisés. Le solde actuel ne signifie pas que l’investissement initial a été récupéré :',
    statusNavWipedOut: 'Fonds propres épuisés (VL = 0)',
    leverageTwrCardHint:
      'Amplifié par le levier du nantissement. Voir aussi le TRI, le solde final et le LTV.',
    leverageTwrTableHint:
      'Le levier du nantissement amplifie le CAGR (TWR), le Sharpe et le Calmar. À lire avec le TRI, le solde final et le LTV.',
    math_twr: 'Valeur liquidative (TWR)',
    math_twr_expl:
      'Fonctionne comme une part de fonds qui démarre à 1. Versements, retraits et emprunts sur nantissement modifient le nombre de parts, pas la VL. Les variations de prix, les intérêts du cash et ceux du prêt modifient la VL. Si les fonds propres sont épuisés, la VL reste à 0 même si des versements ultérieurs reconstituent le solde.',
    math_twr_formula:
      'VL_t = VL_(t-1) × (Actif net_t - F_t) / Actif net_(t-1), avec F_t = C_t - W_t (versements moins retraits, capital emprunté versé compris)',
    // Monte Carlo
    mc_title: 'Simulation de Monte-Carlo',
    mc_subtitle:
      'Un backtest suit le seul marché qui a réellement existé. Ici, chaque profil est testé sur {paths} autres marchés possibles, construits en réarrangeant des périodes réelles.',
    mc_years_label: 'Durée',
    mc_year_unit: '{n} ans',
    mc_run: 'Lancer la simulation',
    mc_cancel: 'Annuler',
    mc_reshuffle: 'Essayer un autre tirage',
    mc_reshuffle_hint: 'Tire un autre ensemble de marchés aléatoires',
    mc_running: 'Simulation en cours…',
    mc_error: "La simulation n'a pas pu se terminer. Le backtest ci-dessus n'est pas affecté.",
    mc_retry: 'Réessayer',
    mc_idle_hint: 'Le calcul se fait en arrière-plan. Vous pouvez continuer à utiliser la page.',
    mc_table_caption: 'Résultats Monte-Carlo par profil',
    mc_col_plan: 'Profil',
    mc_col_ruin: 'Ruine',
    mc_col_loss: 'Perte',
    mc_col_balance: 'Solde final',
    mc_col_drawdown: 'Plus forte baisse',
    mc_col_ruin_hint:
      'Liquidé, ou plus assez pour payer un retrait. Dessous : quand survient la moitié centrale des ruines',
    mc_col_loss_hint: 'Solde plus retraits inférieurs au total versé',
    mc_col_balance_hint: 'Résultat médian (5 % malchanceux à 5 % chanceux)',
    mc_col_drawdown_hint: 'Résultat médian, puis 5 % malchanceux ; sur la valeur liquidative (TWR)',
    mc_chart_title: 'Fourchette des soldes',
    mc_chart_subtitle:
      'Chaque graduation représente 10 fois plus. La bande montre où tombent la plupart des résultats.',
    mc_year_label: 'Année {n}',
    mc_legend_outer: '5 % à 95 %',
    mc_legend_inner: '25 % à 75 %',
    mc_legend_median: 'Résultat médian',
    mc_legend_invested: 'Total versé',
    mc_tip_p95: 'Chanceux (5 % supérieurs)',
    mc_tip_p75: 'Bon (25 % supérieurs)',
    mc_tip_p25: 'Faible (25 % inférieurs)',
    mc_tip_p5: 'Malchanceux (5 % inférieurs)',
    mc_view_plan: 'Afficher le détail de',
    mc_unlucky: 'Pire 5 %',
    mc_ruin_years: 'Années {from}–{to}',
    mc_ruin_title: 'Quand et pourquoi survient la ruine',
    mc_ruin_subtitle: 'Part des {paths} marchés où ce profil était déjà ruiné à chaque année.',
    mc_ruin_none: "Ce profil n'a été ruiné dans aucun des {paths} marchés.",
    mc_ruin_median: 'Ruine médiane',
    mc_ruin_typical: 'Moitié centrale des ruines',
    mc_ruin_count: 'Marchés avec ruine',
    mc_ruin_by_year: "Ruiné avant la fin de l'année {n}",
    mc_ruin_reasons: 'Causes',
    mc_reason_ltv: 'Liquidé',
    mc_reason_ltv_desc: 'Le prêt a dépassé votre limite LTV',
    mc_reason_cash: 'Pas assez de cash',
    mc_reason_cash_desc:
      'Un retrait exigeait plus de cash que le compte n’en avait ; il pouvait rester des fonds',
    mc_reason_shares: 'Pas assez de parts',
    mc_reason_shares_desc:
      'Un retrait exigeait de vendre plus de QQQ ou de QLD que le compte n’en avait ; il pouvait rester d’autres actifs',
    mc_note:
      "Cette simulation réarrange l'historique du marché depuis 2000 ; ce n'est pas une prévision. Les soldes ne sont pas corrigés de l'inflation. Dividendes, impôts et frais ne sont pas inclus.",
  },
  'zh-CN': {
    appTitle: 'QQQ 回测工具',
    profiles: '配置方案',
    addProfile: '添加方案',
    autoGenerate: '自动生成组合',
    confirmAutoGenerate: '这将根据种子方案自动生成组合。是否继续？',
    copyPrefix: '复制-',
    copyProfile: '复制配置方案',
    deleteProfile: '删除配置方案',
    editProfile: '编辑方案',
    details: '详情',
    generate: '生成',
    runComparison: '运行对比',
    backtestWindow: '回测时间窗口',
    startMonth: '开始月份',
    endMonth: '结束月份',
    availableDataWindow: '可用数据',
    profileName: '方案名称',
    chartColor: '图表颜色',
    strategy: '资产策略',
    initialCapital: '初始资金',
    cashYield: '现金年化收益率 (%)',
    recurringInv: '定投设置',
    amount: '金额',
    freq: '频率',
    monthly: '每月',
    quarterly: '每季',
    yearly: '每年',
    contributionMonth: '定投月份',
    month_jan: '1月',
    month_feb: '2月',
    month_mar: '3月',
    month_apr: '4月',
    month_may: '5月',
    month_jun: '6月',
    month_jul: '7月',
    month_aug: '8月',
    month_sep: '9月',
    month_oct: '10月',
    month_nov: '11月',
    month_dec: '12月',
    targetAllocation: '目标持仓比例',
    contributionAllocation: '定投分配比例',
    cash: '现金',
    dcaCash: '定投现金',
    strat_noRebalance: '无再平衡',
    strat_rebalance: '年度再平衡',
    strat_smart: '智能调整',
    strat_flex1: '弹性再平衡-1 (防守)',
    strat_flex2: '弹性再平衡-2 (进取)',
    stockPledge: '资产质押融资',
    loanRate: '贷款利率 %',
    maxLtv: '清算线 LTV %',
    maintMargin: '维持率',
    pledgeRatioQQQ: 'QQQ 抵押率 (0-1)',
    pledgeRatioQLD: 'QLD 抵押率 (0-1)',
    pledgeRatioCash: '现金抵押率 (0-1)',
    annualCashOut: '年度提取现金',
    percentOfQqq: '总资产百分比',
    fixedAmount: '固定金额',
    inflationRate: '通货膨胀率 %',
    leverageWarning:
      '*有效抵押品 = (QQQ*比率 + QLD*比率 + 现金*比率)。若负债 > 有效抵押品的 Max LTV，将面临清算。',
    config_expenseAmount: '年生活花销 ($)',
    spending_buffer: '生活支出与现金储备',
    config_coverageYears: '现金储备年限 (年)',
    interestType: '利息支付方式',
    interestMonthly: '按月支付 (现金)',
    interestMaturity: '到期支付 (单利)',
    interestCapitalized: '本金化 (复利)',
    riskSafe: '极其保守',
    riskModerate: '标准稳健',
    riskAggressive: '激进',
    riskCritical: '极高风险',
    ltvNote: 'LTV 與維持率互為倒數。維持率 167% ≈ LTV 60% (安全)。',
    ltvBasis: 'LTV 计算基准',
    ltvTotalAssets: '总资产市值',
    ltvCollateral: '有效抵押物市值',
    simulationResults: '模拟结果',
    comparingPerformance: '对比方案数量: ',
    bestBalance: '最高最终余额',
    bestCagr: '最高年化回报 (CAGR · TWR)',
    bestIrr: '最高内部收益率 (IRR)',
    perspective_return: '绝对收益视角',
    perspective_risk: '风险与回撤视角',
    perspective_ratio: '风险收益比视角',
    lowestDrawdown: '最低最大回撤',
    bestSharpe: '最高夏普比率',
    realValue: '真实购买力 (剔除通胀)',
    maxRecoveryTime: '最大回撤修复期',
    calmarRatio: '卡玛比率 (收益/风险)',
    worstYear: '最差年度回报',
    atInflation: '按 {rate}% 通胀率计',
    painIndex: '痛苦指数 (溃疡指数)',
    recoveryMonths: '个月',
    bankruptcyAlert: '破产警报',
    bankruptcyDescLtv: '以下策略未能满足适足率检查 (负债 > Max LTV) 并已被清算：',
    bankruptcyDescNegativeCash: '以下策略现金耗尽（现金余额为负）并已被清算：',
    bankruptcyDescNegativeShares: '以下策略某项持仓不足以支付取款并已被清算：',
    bankruptcyDescMixed: '以下策略未能通过偿付能力检查并已被清算：',
    bankruptcyReasonLtv: '超出 LTV 上限',
    bankruptcyReasonNegativeCash: '现金为负',
    bankruptcyReasonNegativeShares: '股数为负',
    portfolioGrowth: '资产增长趋势 (账户净资产)',
    historicalDrawdown: '历史回撤',
    cashAllocationAnalysis: '现金仓位分析',
    cashAnalysisDesc: '展示现金拖累比例 (左轴) vs 绝对现金金额 (右轴)。',
    equityPct: '股票 %',
    cashPct: '现金 %',
    cashAmount: '现金金额',
    perfComparison: '绩效对比表',
    ltvChartTitle: '风险追踪 (LTV / 维持率)',
    ltvChartDesc: '追踪贷款价值比 (LTV)。LTV 越高，清算风险越大。维持率 = 1 / LTV。',
    betaChartTitle: '投资组合 Beta (风险敞口)',
    betaChartDesc: '基于净资产加权的平均 Beta (QQQ=1, QLD=2, 现金=0)。Beta > 1 意味着带有杠杆。',
    col_strategy: '策略',
    col_balance: '余额',
    col_cagr: '年化 (TWR)',
    col_irr: '内部收益率 (IRR)',
    col_maxDD: '最大回撤',
    col_sharpe: '夏普比率',
    col_calmar: '卡玛比率',
    col_pain: '痛苦指数',
    // Reports
    viewDetails: '查看明细',
    reportTitle: '详细财务报告',
    tabJournal: '月度流水账',
    tabBalanceSheet: '家庭资产负债表 (半年度)',
    date: '日期',
    event: '交易事件',
    netCashFlow: '净现金流',
    assets: '资产项目',
    liabilities: '负债与权益',
    equity: '净资产 (权益)',
    totalAssets: '总资产',
    loanPrincipal: '借款本金',
    accruedInterest: '应计未付利息',
    totalDebt: '总负债',
    marginLtv: '融资 LTV %',
    close: '关闭',
    shares: '股数',
    price: '市价',
    // Math Models
    math_title: '绩效指标数学模型',
    math_cagr: '复合年均增长率 (CAGR · TWR)',
    math_cagr_expl:
      '策略本身的年化涨幅，从首次入金的月份开始，用单位净值计算。旧版按账户余额计算，会把新投入的本金也当成收益，所以有定投时旧数字偏高。（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
    math_cagr_formula: 'CAGR = (期末单位净值 / 期初单位净值)^(1/年数) - 1',
    math_irr: '内部收益率 (IRR)',
    math_irr_expl:
      '考虑了资金进出时间（如定投）的真实回报率。它是使所有现金流的净现值 (NPV) 等于零的折现率，使用牛顿迭代法求解。',
    math_irr_formula: 'NPV = Σ (现金流_t / (1 + IRR)^t) = 0',
    math_dd: '最大回撤 (Max Drawdown)',
    math_dd_expl:
      '在选定周期内，从某个高点到之后低点的最大跌幅。（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
    math_dd_formula: 'MaxDD = (单位净值峰值 - 单位净值谷值) / 单位净值峰值',
    math_sharpe: '夏普比率 (Sharpe Ratio)',
    math_sharpe_expl:
      '衡量风险调整后的收益，即每承受一单位波动能换来多少超额回报，按单位净值的月度涨跌计算。月度波动几乎为零时（标准差 ≤ 1e-9，例如纯现金）记为 0。（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
    math_sharpe_formula: 'Sharpe = (平均回报率 - 无风险利率) / 回报率标准差',
    math_calmar: '卡玛比率 (TWR)',
    math_calmar_expl:
      '衡量收益与最大回撤风险的比值。收益和回撤都用单位净值计算，口径一致、可以直接比较。（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
    math_calmar_formula: 'CalmarRatio = CAGR (TWR) / 最大回撤 (TWR)',
    math_pain: '痛苦指数 (Ulcer Index)',
    math_pain_expl:
      '衡量回撤的深度和持续时间。不同于最大回撤只记录单点最差情况，痛苦指数捕捉了处于亏损状态的“累积压力”。数值越低表示投资过程越平稳舒适。（按单位净值 TWR 计算，已剔除定投、取款和借款本金的进出，但包含贷款利息和杠杆的影响。）',
    math_pain_formula: 'Pain Index = √[ Σ(当日回撤%^2) / 样本总数 ]',
    done: '完成',
    dataRange: '数据范围',
    appDesc:
      '模拟 QQQ (纳斯达克100) 和 QLD (2倍杠杆) 的多种投资策略。创建多个方案以对比不同的资产配置和现金管理逻辑。',
    exportData: '导出配置',
    importData: '导入配置',
    downloadReport: '下载专业报告 (PDF)',
    reportGeneratedBy: '由策略回测系统生成',
    strategyAnalysis: '投资策略绩效分析报告',
    executiveSummary: '核心绩效摘要',
    visualAnalysis: '图表可视化分析',
    aiAnalysisNote: 'AI 分析专用 segment：以下数据已为 AI 解析进行结构化处理。',
    legalDisclaimer:
      '风险提示：本报告仅供模拟参考，过往业绩不代表未来表现。投资有风险，入市需谨慎。',
    dragToZoom: '按住并拖动以缩放',
    resetZoom: '重置缩放',
    selectionMode: '框选模式',
    selectionModeActive: '精准缩放已开启',
    showBenchmark: '显示基准线 (QQQ & QLD)',
    calculating: '正在计算中...',
    calculationDesc: '正在为 400 多个组合运行回测模拟',
    largeSetWarning: '为保证性能，图表仅展示排名靠前的 10 个及回撤最大的 5 个方案。',
    clearAll: '清空所有方案',
    confirmClearAll: '您确定要删除所有配置方案吗？此操作无法撤销。',
    liveMonitor: '市场晴雨表',
    backtestView: '历史回测',
    liveMonitorTitle: 'QQQ 资金流与风险监测',
    connectingMonitor: '正在连接加密信号...',
    monitorDisclaimer: '实验性存量资金风险敞口及增量资金信号。非实时交易信号，不构成投资建议。',
    collapseSidebar: '收起配置栏',
    openSidebar: '展开配置栏',
    zoomed: '已缩放',
    bankrupt: '已清算',
    refresh: '刷新',
    openInNewTab: '在新标签页打开',
    initAlloc: '初始',
    dcaAlloc: '定投',
    finalEquity: '期末净资产',
    finalCash: '期末现金',
    finalDebt: '期末负债',
    finalLtv: '期末 LTV',
    noProfilesHint: '创建一个策略方案即可开始 QQQ 与 QLD 的历史回测分析。',
    readyToRunHint: '完成参数调整后，点击运行对比以刷新全部绩效图表。',
    riskFirstSubtitle: '回测首要用于检验极端行情下的存活率与风控韧性，过往绩效不代表未来表现。',
    solvencyTitle: '偿付能力与破产压力检验',
    solvencyAllSurvived: '全部策略通过历史极端行情压力测试，未触发破产清算。',
    solvencySurvivedCount: '存活方案',
    solvencyLiquidatedCount: '破产清算',
    worstDrawdownAcrossAll: '全组最大回撤极值',
    longestUnderwater: '最长深水修复期',
    peakLtvObserved: '历史峰值 LTV',
    peakBetaObserved: '历史峰值 Beta',
    statusSurvived: '存活',
    col_status: '存活状态',
    col_recovery: '修复期',
    col_worstYear: '最差年份',
    sectionRiskDiagnostics: '风险暴露与极端回撤诊断',
    sectionHistoricalReference: '历史收益参考',
    historicalReferenceNote: '仅供历史路径复盘参考，历史业绩无法预测或代表未来收益。',
    // Unit NAV (TWR) vs account cash flows
    twrRiskSectionNote:
      '按单位净值 (TWR) 计算：定投、取款和借款本金都不算作盈亏，贷款利息和杠杆影响则计入。',
    twrRatioSectionNote: '按单位净值 (TWR) 计算：收益和风险都已剔除外部资金进出。',
    tableBasisLegend:
      '分隔线左侧：单位净值 (TWR)，看策略本身表现；右侧：账户资金流 (IRR / $)，看你实际赚了多少。',
    drawdownBasisSubtitle: '按单位净值 (TWR) 计算，定投不会掩盖下跌，取款也不会被当成下跌。',
    annualReturnsBasisSubtitle: '按单位净值 (TWR) 计算的自然年回报。',
    growthModeEquity: '账户净资产 ($)',
    growthModeUnitNav: '单位净值 (TWR)',
    portfolioGrowthUnitNav: '资产增长趋势 (单位净值 · TWR)',
    unitNavLabel: '单位净值',
    cagrBasisChangeNotice:
      'CAGR 现在按单位净值 (TWR) 计算。有定投时，数字通常比以前低，因为旧算法把后来追加的本金也算成了收益。建议和 IRR 对照看：CAGR 反映策略本身的表现，IRR 反映你的资金按实际进出时间得到的回报。',
    solvencyWipeoutAlert: '穿仓警示',
    solvencyWipeoutDesc:
      '没有策略被清算，但以下策略的原有投资曾经全部亏光，单位净值已归零。当前余额不代表原有投资已恢复。',
    solvencyWipeoutSubNotice: '以下策略未被清算，但曾经穿仓。当前余额不代表原有投资已恢复：',
    statusNavWipedOut: '曾穿仓（单位净值已归零）',
    leverageTwrCardHint: '受质押杠杆放大，请同时查看 IRR、期末余额和 LTV。',
    leverageTwrTableHint:
      '质押杠杆会放大年化 (TWR)、夏普比率和卡玛比率，请结合 IRR、期末余额和 LTV 一起看。',
    math_twr: '单位净值 (TWR)',
    math_twr_expl:
      '和基金净值一样，从 1 开始。定投、取款和质押借款只改变份额，不改变净值；价格涨跌、现金利息和贷款利息才改变净值。一旦穿仓，净值会一直保持 0，即使之后入金让余额重新变多。',
    math_twr_formula:
      '单位净值_t = 单位净值_(t-1) × (净资产_t - F_t) / 净资产_(t-1)，其中 F_t = C_t - W_t（存入减去取出，取出包含借出的贷款本金）',
    // Monte Carlo
    mc_title: '蒙特卡洛模拟',
    mc_subtitle:
      '回测只看真实发生过的那一条行情。这里把真实历史一段一段重新组合，拼出 {paths} 种可能的行情，让每个方案都跑一遍。',
    mc_years_label: '模拟时长',
    mc_year_unit: '{n} 年',
    mc_run: '开始模拟',
    mc_cancel: '取消',
    mc_reshuffle: '换一批行情',
    mc_reshuffle_hint: '重新抽取另一批随机行情',
    mc_running: '模拟中…',
    mc_error: '模拟没有完成，上面的回测结果不受影响。',
    mc_retry: '重试',
    mc_idle_hint: '计算在后台进行，你可以继续操作页面。',
    mc_table_caption: '各方案的蒙特卡洛结果',
    mc_col_plan: '方案',
    mc_col_ruin: '破产',
    mc_col_loss: '亏本',
    mc_col_balance: '期末余额',
    mc_col_drawdown: '中途最大跌幅',
    mc_col_ruin_hint: '爆仓，或者不够支付要取的钱。下面是中间一半破产发生的时间',
    mc_col_loss_hint: '剩下的钱加上取出的钱，少于投入的钱',
    mc_col_balance_hint: '居中结果（运气最差 5% 到最好 5%）',
    mc_col_drawdown_hint: '居中结果，以及运气最差 5% 时；按单位净值 (TWR) 计算',
    mc_chart_title: '账户余额的范围',
    mc_chart_subtitle: '纵轴每上一格是 10 倍。色带表示大多数结果落在哪里。',
    mc_year_label: '第 {n} 年',
    mc_legend_outer: '5% 到 95%',
    mc_legend_inner: '25% 到 75%',
    mc_legend_median: '居中结果',
    mc_legend_invested: '累计投入',
    mc_tip_p95: '运气很好（前 5%）',
    mc_tip_p75: '偏好（前 25%）',
    mc_tip_p25: '偏差（后 25%）',
    mc_tip_p5: '运气很差（后 5%）',
    mc_view_plan: '查看方案',
    mc_unlucky: '运气差时',
    mc_ruin_years: '第\u00a0{from}–{to}\u00a0年',
    mc_ruin_title: '什么时候破产、为什么',
    mc_ruin_subtitle: '{paths} 种行情里，到每一年为止，这个方案已经破产的比例。',
    mc_ruin_none: '{paths} 种行情里，这个方案一次也没有破产。',
    mc_ruin_median: '居中的破产时间',
    mc_ruin_typical: '中间一半发生在',
    mc_ruin_count: '破产的行情',
    mc_ruin_by_year: '到第 {n} 年为止已破产',
    mc_ruin_reasons: '破产原因',
    mc_reason_ltv: '爆仓',
    mc_reason_ltv_desc: '借款占比超过了你设的 LTV 上限',
    mc_reason_cash: '现金不够',
    mc_reason_cash_desc: '要取的现金超过账户里的现金，但可能还持有基金',
    mc_reason_shares: '持仓不够',
    mc_reason_shares_desc: '取钱时要卖的 QQQ 或 QLD 超过手里的份额，但可能还有别的资产',
    mc_note:
      '这是把 2000 年以来的历史重新组合，不是预测。金额没有扣除通胀，也没有计入分红、税和手续费。',
  },
  'zh-TW': {
    appTitle: 'QQQ 回測工具',
    profiles: '配置方案',
    addProfile: '新增方案',
    autoGenerate: '自動生成組合',
    confirmAutoGenerate: '這將根據種子方案自動生成組合。是否繼續？',
    copyPrefix: '複製-',
    copyProfile: '複製配置方案',
    deleteProfile: '刪除配置方案',
    editProfile: '編輯方案',
    details: '詳情',
    generate: '生成',
    runComparison: '執行對比',
    backtestWindow: '回測時間窗口',
    startMonth: '開始月份',
    endMonth: '結束月份',
    availableDataWindow: '可用數據',
    profileName: '方案名稱',
    chartColor: '圖表顏色',
    strategy: '資產策略',
    initialCapital: '初始資金',
    cashYield: '現金年化收益率 (%)',
    recurringInv: '定期定額設定',
    amount: '金額',
    freq: '頻率',
    monthly: '每月',
    quarterly: '每季',
    yearly: '每年',
    contributionMonth: '定投月份',
    month_jan: '1月',
    month_feb: '2月',
    month_mar: '3月',
    month_apr: '4月',
    month_may: '5月',
    month_jun: '6月',
    month_jul: '7月',
    month_aug: '8月',
    month_sep: '9月',
    month_oct: '10月',
    month_nov: '11月',
    month_dec: '12月',
    targetAllocation: '目標持倉比例',
    contributionAllocation: '定投分配比例',
    cash: '現金',
    dcaCash: '定投現金',
    strat_noRebalance: '無再平衡',
    strat_rebalance: '年度再平衡',
    strat_smart: '智能調整',
    strat_flex1: '彈性再平衡-1 (防守)',
    strat_flex2: '彈性再平衡-2 (進取)',
    stockPledge: '資產質押融資',
    loanRate: '貸款利率 %',
    maxLtv: '清算線 LTV %',
    maintMargin: '維持率',
    pledgeRatioQQQ: 'QQQ 抵押率 (0-1)',
    pledgeRatioQLD: 'QLD 抵押率 (0-1)',
    pledgeRatioCash: '現金抵押率 (0-1)',
    annualCashOut: '年度提取現金',
    percentOfQqq: '總資產百分比',
    fixedAmount: '固定金額',
    inflationRate: '通貨膨脹率 %',
    leverageWarning:
      '*有效抵押品 = (QQQ*比率 + QLD*比率 + 現金*比率)。若負債 > 有效抵押品的 Max LTV，將面臨清算。',
    config_expenseAmount: '年生活花銷 ($)',
    spending_buffer: '生活支出與現金儲備',
    config_coverageYears: '現金儲備年限 (年)',
    interestType: '利息支付方式',
    interestMonthly: '按月支付 (現金)',
    interestMaturity: '到期支付 (單利)',
    interestCapitalized: '本金化 (複利)',
    riskSafe: '極其保守',
    riskModerate: '標準穩健',
    riskAggressive: '激進',
    riskCritical: '極高風險',
    ltvNote: 'LTV 與維持率互為倒數。維持率 167% ≈ LTV 60% (安全)。',
    ltvBasis: 'LTV 計算基準',
    ltvTotalAssets: '總資產市值',
    ltvCollateral: '有效抵押物市值',
    simulationResults: '模擬結果',
    comparingPerformance: '對比方案數量: ',
    bestBalance: '最高最終餘額',
    bestCagr: '最高年化回報 (CAGR · TWR)',
    bestIrr: '最高內部收益率 (IRR)',
    perspective_return: '絕對收益視角',
    perspective_risk: '風險與回撤視角',
    perspective_ratio: '風險收益比視角',
    lowestDrawdown: '最低最大回撤',
    bestSharpe: '最高夏普比率',
    realValue: '真實購買力 (剔除通脹)',
    maxRecoveryTime: '最大回撤修復期',
    calmarRatio: '卡瑪比率 (收益/風險)',
    worstYear: '最差年度回報',
    atInflation: '按 {rate}% 通脹率計',
    painIndex: '痛苦指數 (潰瘍指數)',
    recoveryMonths: '個月',
    bankruptcyAlert: '破產警報',
    bankruptcyDescLtv: '以下策略未能滿足適足率檢查 (負債 > Max LTV) 並已被清算：',
    bankruptcyDescNegativeCash: '以下策略現金耗盡（現金餘額為負）並已被清算：',
    bankruptcyDescNegativeShares: '以下策略某項持倉不足以支付提款並已被清算：',
    bankruptcyDescMixed: '以下策略未能通過償付能力檢查並已被清算：',
    bankruptcyReasonLtv: '超出 LTV 上限',
    bankruptcyReasonNegativeCash: '現金為負',
    bankruptcyReasonNegativeShares: '股數為負',
    portfolioGrowth: '資產增長趨勢 (帳戶淨資產)',
    historicalDrawdown: '歷史回撤',
    cashAllocationAnalysis: '現金倉位分析',
    cashAnalysisDesc: '展示現金拖累比例 (左軸) vs 絕對現金金額 (右軸)。',
    equityPct: '股票 %',
    cashPct: '現金 %',
    cashAmount: '現金金額',
    perfComparison: '績效對比表',
    ltvChartTitle: '風險追蹤 (LTV / 維持率)',
    ltvChartDesc: '追蹤貸款價值比 (LTV)。LTV 越高，清算風險越大。維持率 = 1 / LTV。',
    betaChartTitle: '投資組合 Beta (風險敞口)',
    betaChartDesc: '基於淨資產加權的平均 Beta (QQQ=1, QLD=2, 現金=0)。Beta > 1 意味著帶有槓桿。',
    col_strategy: '策略',
    col_balance: '餘額',
    col_cagr: '年化 (TWR)',
    col_irr: '內部收益率 (IRR)',
    col_maxDD: '最大回撤',
    col_sharpe: '夏普比率',
    col_calmar: '卡瑪比率',
    col_pain: '痛苦指數',
    // Reports
    viewDetails: '查看明細',
    reportTitle: '詳細財務報告',
    tabJournal: '月度流水帳',
    tabBalanceSheet: '家庭資產負債表 (半年度)',
    date: '日期',
    event: '交易事件',
    netCashFlow: '淨現金流',
    assets: '資產項目',
    liabilities: '負債與權益',
    equity: '淨資產 (權益)',
    totalAssets: '總資產',
    loanPrincipal: '借款本金',
    accruedInterest: '應計未付利息',
    totalDebt: '總負債',
    marginLtv: '融資 LTV %',
    close: '關閉',
    shares: '股數',
    price: '市價',
    // Math Models
    math_title: '績效指標數學模型',
    math_cagr: '複合年均增長率 (CAGR · TWR)',
    math_cagr_expl:
      '策略本身的年化漲幅，從首次入金的月份開始，用單位淨值計算。舊版依帳戶餘額計算，會把新投入的本金也當成收益，所以有定投時舊數字偏高。（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    math_cagr_formula: 'CAGR = (期末單位淨值 / 期初單位淨值)^(1/年數) - 1',
    math_irr: '內部收益率 (IRR)',
    math_irr_expl:
      '考慮了資金進出時間（如定投）的真實回報率。它是使所有現金流的淨現值 (NPV) 等於零的折現率，使用牛頓迭代法求解。',
    math_irr_formula: 'NPV = Σ (現金流_t / (1 + IRR)^t) = 0',
    math_dd: '最大回撤 (Max Drawdown)',
    math_dd_expl:
      '在選定週期內，從某個高點到之後低點的最大跌幅。（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    math_dd_formula: 'MaxDD = (單位淨值峰值 - 單位淨值谷值) / 單位淨值峰值',
    math_sharpe: '夏普比率 (Sharpe Ratio)',
    math_sharpe_expl:
      '衡量風險調整後的收益，即每承受一單位波動能換來多少超額回報，依單位淨值的月度漲跌計算。月度波動幾乎為零時（標準差 ≤ 1e-9，例如純現金）記為 0。（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    math_sharpe_formula: 'Sharpe = (平均回報率 - 無風險利率) / 回報率標準差',
    math_calmar: '卡瑪比率 (TWR)',
    math_calmar_expl:
      '衡量收益與最大回撤風險的比值。收益和回撤都用單位淨值計算，口徑一致、可以直接比較。（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    math_calmar_formula: 'CalmarRatio = CAGR (TWR) / 最大回撤 (TWR)',
    math_pain: '痛苦指數 (Ulcer Index)',
    math_pain_expl:
      '衡量回撤的深度和持續時間。不同於最大回撤只記錄單點最差情況，痛苦指數捕捉了處於虧損狀態的“累積壓力”。數值越低表示投資過程越平穩舒適。（依單位淨值 TWR 計算，已剔除定投、提款和借款本金的進出，但包含貸款利息和槓桿的影響。）',
    math_pain_formula: 'Pain Index = √[ Σ(當日回撤%^2) / 樣本總數 ]',
    done: '完成',
    dataRange: '數據範圍',
    appDesc:
      '模擬 QQQ (納斯達克100) 和 QLD (2倍槓桿) 的多種投資策略。創建多個方案以對比不同的資產配置和現金管理邏輯。',
    exportData: '匯出配置',
    importData: '匯入配置',
    downloadReport: '下載專業報告 (PDF)',
    reportGeneratedBy: '由策略回測系統產生',
    strategyAnalysis: '投資策略績效分析報告',
    executiveSummary: '核心績效摘要',
    visualAnalysis: '圖表視覺化分析',
    aiAnalysisNote: 'AI 分析專用 segment：以下數據已為 AI 解析進行結構化處理。',
    legalDisclaimer:
      '風險提示：本報告僅供模擬參考，過往業績不代表未來表現。投資有風險，入市需謹慎。',
    dragToZoom: '按住並拖動以縮放',
    resetZoom: '重置縮放',
    selectionMode: '框選模式',
    selectionModeActive: '精準縮放已開啟',
    showBenchmark: '顯示基準線 (QQQ & QLD)',
    calculating: '正在計算中...',
    calculationDesc: '正在為 400 多個組合運行回測模擬',
    largeSetWarning: '為保證性能，圖表僅展示排名靠前的 10 個及回撤最大的 5 個方案。',
    clearAll: '清空所有方案',
    confirmClearAll: '您確定要刪除所有配置方案嗎？此操作無法撤銷。',
    liveMonitor: '市場晴雨表',
    backtestView: '歷史回測',
    liveMonitorTitle: 'QQQ 資金流與風險監測',
    connectingMonitor: '正在連接加密信號...',
    monitorDisclaimer: '實驗性存量資金風險敞口及增量資金信號。非實時交易信號，不構成投資建議。',
    collapseSidebar: '收合配置欄',
    openSidebar: '展開配置欄',
    zoomed: '已縮放',
    bankrupt: '已清算',
    refresh: '重新整理',
    openInNewTab: '在新分頁開啟',
    initAlloc: '初始',
    dcaAlloc: '定投',
    finalEquity: '期末淨資產',
    finalCash: '期末現金',
    finalDebt: '期末負債',
    finalLtv: '期末 LTV',
    noProfilesHint: '建立一個策略方案即可開始 QQQ 與 QLD 的歷史回測分析。',
    readyToRunHint: '完成參數調整後，點擊執行對比以更新全部績效圖表。',
    riskFirstSubtitle: '回測首要用於檢驗極端行情下的存活率與風控韌性，過往績效不代表未來表現。',
    solvencyTitle: '償付能力與破產壓力檢驗',
    solvencyAllSurvived: '全部策略通過歷史極端行情壓力測試，未觸發破產清算。',
    solvencySurvivedCount: '存活方案',
    solvencyLiquidatedCount: '破產清算',
    worstDrawdownAcrossAll: '全組最大回撤極值',
    longestUnderwater: '最長深水修復期',
    peakLtvObserved: '歷史峰值 LTV',
    peakBetaObserved: '歷史峰值 Beta',
    statusSurvived: '存活',
    col_status: '存活狀態',
    col_recovery: '修復期',
    col_worstYear: '最差年份',
    sectionRiskDiagnostics: '風險暴露與極端回撤診斷',
    sectionHistoricalReference: '歷史收益參考',
    historicalReferenceNote: '僅供歷史路徑覆盤參考，歷史業績無法預測或代表未來收益。',
    // Unit NAV (TWR) vs account cash flows
    twrRiskSectionNote:
      '依單位淨值 (TWR) 計算：定投、提款和借款本金都不算作盈虧，貸款利息和槓桿影響則計入。',
    twrRatioSectionNote: '依單位淨值 (TWR) 計算：收益和風險都已剔除外部資金進出。',
    tableBasisLegend:
      '分隔線左側：單位淨值 (TWR)，看策略本身表現；右側：帳戶資金流 (IRR / $)，看你實際賺了多少。',
    drawdownBasisSubtitle: '依單位淨值 (TWR) 計算，定投不會掩蓋下跌，提款也不會被當成下跌。',
    annualReturnsBasisSubtitle: '依單位淨值 (TWR) 計算的自然年回報。',
    growthModeEquity: '帳戶淨資產 ($)',
    growthModeUnitNav: '單位淨值 (TWR)',
    portfolioGrowthUnitNav: '資產增長趨勢 (單位淨值 · TWR)',
    unitNavLabel: '單位淨值',
    cagrBasisChangeNotice:
      'CAGR 現在依單位淨值 (TWR) 計算。有定投時，數字通常比以前低，因為舊算法把後來追加的本金也算成了收益。建議和 IRR 對照看：CAGR 反映策略本身的表現，IRR 反映你的資金依實際進出時間得到的回報。',
    solvencyWipeoutAlert: '穿倉警示',
    solvencyWipeoutDesc:
      '沒有策略被清算，但以下策略的原有投資曾經全部虧光，單位淨值已歸零。目前餘額不代表原有投資已恢復。',
    solvencyWipeoutSubNotice: '以下策略未被清算，但曾經穿倉。目前餘額不代表原有投資已恢復：',
    statusNavWipedOut: '曾穿倉（單位淨值已歸零）',
    leverageTwrCardHint: '受質押槓桿放大，請同時查看 IRR、期末餘額和 LTV。',
    leverageTwrTableHint:
      '質押槓桿會放大年化 (TWR)、夏普比率和卡瑪比率，請結合 IRR、期末餘額和 LTV 一起看。',
    math_twr: '單位淨值 (TWR)',
    math_twr_expl:
      '和基金淨值一樣，從 1 開始。定投、提款和質押借款只改變份額，不改變淨值；價格漲跌、現金利息和貸款利息才改變淨值。一旦穿倉，淨值會一直保持 0，即使之後入金讓餘額重新變多。',
    math_twr_formula:
      '單位淨值_t = 單位淨值_(t-1) × (淨資產_t - F_t) / 淨資產_(t-1)，其中 F_t = C_t - W_t（存入減去取出，取出包含借出的貸款本金）',
    // Monte Carlo
    mc_title: '蒙地卡羅模擬',
    mc_subtitle:
      '回測只看真實發生過的那一條行情。這裡把真實歷史一段一段重新組合，拼出 {paths} 種可能的行情，讓每個方案都跑一遍。',
    mc_years_label: '模擬時長',
    mc_year_unit: '{n} 年',
    mc_run: '開始模擬',
    mc_cancel: '取消',
    mc_reshuffle: '換一批行情',
    mc_reshuffle_hint: '重新抽取另一批隨機行情',
    mc_running: '模擬中…',
    mc_error: '模擬沒有完成，上面的回測結果不受影響。',
    mc_retry: '重試',
    mc_idle_hint: '計算在背景進行，你可以繼續操作頁面。',
    mc_table_caption: '各方案的蒙地卡羅結果',
    mc_col_plan: '方案',
    mc_col_ruin: '破產',
    mc_col_loss: '虧本',
    mc_col_balance: '期末餘額',
    mc_col_drawdown: '中途最大跌幅',
    mc_col_ruin_hint: '爆倉，或者不夠支付要取的錢。下面是中間一半破產發生的時間',
    mc_col_loss_hint: '剩下的錢加上取出的錢，少於投入的錢',
    mc_col_balance_hint: '居中結果（運氣最差 5% 到最好 5%）',
    mc_col_drawdown_hint: '居中結果，以及運氣最差 5% 時；依單位淨值 (TWR) 計算',
    mc_chart_title: '帳戶餘額的範圍',
    mc_chart_subtitle: '縱軸每上一格是 10 倍。色帶表示大多數結果落在哪裡。',
    mc_year_label: '第 {n} 年',
    mc_legend_outer: '5% 到 95%',
    mc_legend_inner: '25% 到 75%',
    mc_legend_median: '居中結果',
    mc_legend_invested: '累計投入',
    mc_tip_p95: '運氣很好（前 5%）',
    mc_tip_p75: '偏好（前 25%）',
    mc_tip_p25: '偏差（後 25%）',
    mc_tip_p5: '運氣很差（後 5%）',
    mc_view_plan: '查看方案',
    mc_unlucky: '運氣差時',
    mc_ruin_years: '第\u00a0{from}–{to}\u00a0年',
    mc_ruin_title: '什麼時候破產、為什麼',
    mc_ruin_subtitle: '{paths} 種行情裡，到每一年為止，這個方案已經破產的比例。',
    mc_ruin_none: '{paths} 種行情裡，這個方案一次也沒有破產。',
    mc_ruin_median: '居中的破產時間',
    mc_ruin_typical: '中間一半發生在',
    mc_ruin_count: '破產的行情',
    mc_ruin_by_year: '到第 {n} 年為止已破產',
    mc_ruin_reasons: '破產原因',
    mc_reason_ltv: '爆倉',
    mc_reason_ltv_desc: '借款占比超過了你設的 LTV 上限',
    mc_reason_cash: '現金不夠',
    mc_reason_cash_desc: '要取的現金超過帳戶裡的現金，但可能還持有基金',
    mc_reason_shares: '持倉不夠',
    mc_reason_shares_desc: '取錢時要賣的 QQQ 或 QLD 超過手裡的份額，但可能還有別的資產',
    mc_note:
      '這是把 2000 年以來的歷史重新組合，不是預測。金額沒有扣除通膨，也沒有計入股息、稅和手續費。',
  },
}

interface LanguageContextType {
  language: Language
  setLanguage: (lang: Language) => void
  t: (key: string) => string
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined)

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => detectInitialLanguage())

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language
    }
  }, [language])

  const setLanguage = (lang: Language) => {
    if (lang !== language) {
      trackEvent('language_changed', { fromLanguage: language, toLanguage: lang })
    }
    setLanguageState(lang)
    try {
      window.localStorage.setItem('app_language', lang)
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }

  const t = (key: string) => {
    return dictionaries[language][key] || key
  }

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  )
}

export const useTranslation = () => {
  const context = useContext(LanguageContext)
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider')
  }
  return context
}
