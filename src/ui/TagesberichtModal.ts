import type { EventBus } from '../core/EventBus';
import type { StateStore, TagesberichtSnapshot } from '../core/StateStore';
import { REPAIR_PARTS } from '../data/repairCatalog';
import { STEP_15_STRINGS } from '../data/strings';

/**
 * 3D-pinned DOM sheet for the end-of-day Tagesbericht resting over the nightstand notebook.
 * Displays real StateStore data only (no placeholder bills or expenses).
 * All new Step 1.5 labels are read from src/data/strings.ts.
 */
export class TagesberichtModal {
  private readonly root: HTMLElement;
  private readonly dayValue: HTMLElement;
  private readonly repairsValue: HTMLElement;
  private readonly earningsValue: HTMLElement;
  private readonly balanceValue: HTMLElement;
  private readonly jobsList: HTMLUListElement;
  private readonly waitingBanner: HTMLDivElement;
  private readonly newDayButton: HTMLButtonElement;
  private readonly eventBus: EventBus;
  private readonly unsubs: (() => void)[] = [];

  public constructor(
    mountTarget: HTMLElement,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    this.eventBus = eventBus;

    this.root = document.createElement('section');
    this.root.className = 'report-sheet';
    this.root.setAttribute('data-hud-interactive', 'true');
    this.root.setAttribute('aria-label', STEP_15_STRINGS.reportTitleLatin);
    this.root.hidden = true;

    const header = document.createElement('div');
    header.className = 'report-header';

    const title = document.createElement('h2');
    title.className = 'report-title';
    title.append(`${STEP_15_STRINGS.reportTitlePrefix} — `);
    const titleLatin = document.createElement('bdi');
    titleLatin.textContent = STEP_15_STRINGS.reportTitleLatin;
    title.appendChild(titleLatin);

    const dayBadge = document.createElement('div');
    dayBadge.className = 'report-day-badge';
    dayBadge.append(`${STEP_15_STRINGS.reportDayLabel} `);
    this.dayValue = document.createElement('bdi');
    dayBadge.appendChild(this.dayValue);

    header.append(title, dayBadge);

    const statsGrid = document.createElement('div');
    statsGrid.className = 'report-stats-grid';

    const repairsStat = this.createStatCell(STEP_15_STRINGS.reportRepairsCountLabel);
    this.repairsValue = repairsStat.value;

    const earningsStat = this.createStatCell(STEP_15_STRINGS.reportDailyEarningsLabel);
    this.earningsValue = earningsStat.value;
    this.earningsValue.classList.add('report-value-positive');

    const balanceStat = this.createStatCell(STEP_15_STRINGS.reportNewBalanceLabel);
    this.balanceValue = balanceStat.value;

    statsGrid.append(repairsStat.cell, earningsStat.cell, balanceStat.cell);

    const jobsHeader = document.createElement('div');
    jobsHeader.className = 'report-section-title';
    jobsHeader.textContent = STEP_15_STRINGS.reportJobsHeader;

    this.jobsList = document.createElement('ul');
    this.jobsList.className = 'report-jobs-list';

    this.waitingBanner = document.createElement('div');
    this.waitingBanner.className = 'report-waiting-banner';
    this.waitingBanner.hidden = true;

    this.newDayButton = document.createElement('button');
    this.newDayButton.type = 'button';
    this.newDayButton.className = 'report-new-day-btn';
    this.newDayButton.setAttribute('data-hud-interactive', 'true');
    this.newDayButton.textContent = STEP_15_STRINGS.reportNewDayButton;
    this.newDayButton.addEventListener('click', this.handleNewDayClick);

    this.root.append(
      header,
      statsGrid,
      jobsHeader,
      this.jobsList,
      this.waitingBanner,
      this.newDayButton,
    );
    mountTarget.appendChild(this.root);

    this.syncFromState(
      stateStore.getState().dayPhase,
      stateStore.getState().reportSnapshot,
    );

    this.unsubs.push(
      stateStore.subscribe((next) => {
        this.syncFromState(next.dayPhase, next.reportSnapshot);
      }),
    );
  }

  private createStatCell(labelText: string): {
    readonly cell: HTMLDivElement;
    readonly value: HTMLElement;
  } {
    const cell = document.createElement('div');
    cell.className = 'report-stat-cell';

    const label = document.createElement('span');
    label.className = 'report-stat-label';
    label.textContent = labelText;

    const value = document.createElement('bdi');
    value.className = 'report-stat-value';

    cell.append(label, value);
    return { cell, value };
  }

  private syncFromState(
    dayPhase: ReturnType<StateStore['getState']>['dayPhase'],
    snapshot: TagesberichtSnapshot | null,
  ): void {
    const visible = dayPhase === 'report' && snapshot !== null;
    this.root.hidden = !visible;
    if (!visible) {
      return;
    }

    this.dayValue.textContent = String(snapshot.day);
    this.repairsValue.textContent = String(snapshot.repairsCompleted);
    this.earningsValue.textContent = `+${String(snapshot.totalEarningsEur)} €`;
    this.balanceValue.textContent = `${String(snapshot.newBalanceEur)} €`;

    this.jobsList.replaceChildren();
    if (snapshot.completedJobs.length === 0) {
      const emptyItem = document.createElement('li');
      emptyItem.className = 'report-job-empty';
      emptyItem.textContent = STEP_15_STRINGS.reportNoJobsToday;
      this.jobsList.appendChild(emptyItem);
    } else {
      for (const job of snapshot.completedJobs) {
        const li = document.createElement('li');
        li.className = 'report-job-row';

        const left = document.createElement('span');
        const nameBdi = document.createElement('bdi');
        nameBdi.textContent = job.customerName;
        const partBdi = document.createElement('bdi');
        partBdi.className = 'report-job-part';
        partBdi.textContent = REPAIR_PARTS[job.faultyPart].code;
        left.append(nameBdi, ' · ', partBdi);

        const reward = document.createElement('bdi');
        reward.className = 'report-job-reward';
        reward.textContent = `+${String(job.rewardEur)} €`;

        li.append(left, reward);
        this.jobsList.appendChild(li);
      }
    }

    if (snapshot.hasWaitingCustomer && snapshot.waitingCustomerName) {
      this.waitingBanner.hidden = false;
      this.waitingBanner.replaceChildren(
        `${STEP_15_STRINGS.reportWaitingCustomerPrefix} `,
      );
      const customerBdi = document.createElement('bdi');
      customerBdi.textContent = snapshot.waitingCustomerName;
      this.waitingBanner.appendChild(customerBdi);
      if (snapshot.waitingCustomerSource) {
        this.waitingBanner.append(' · ');
        const srcBdi = document.createElement('bdi');
        srcBdi.textContent = snapshot.waitingCustomerSource;
        this.waitingBanner.appendChild(srcBdi);
      }
    } else {
      this.waitingBanner.hidden = true;
    }
  }

  private readonly handleNewDayClick = (): void => {
    this.eventBus.emit('report:close');
  };

  public dispose(): void {
    this.newDayButton.removeEventListener('click', this.handleNewDayClick);
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
