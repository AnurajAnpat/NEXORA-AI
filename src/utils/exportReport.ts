import type { NexusTask } from '../shared/types';

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportTaskAsJson(task: NexusTask): void {
  const sanitized = {
    exportedAt: new Date().toISOString(),
    platform: 'MYRA NEXUS × IRYS',
    task,
  };
  triggerDownload(
    `${task.id}-report.json`,
    JSON.stringify(sanitized, null, 2),
    'application/json',
  );
}

export function exportTaskAsMarkdown(task: NexusTask): void {
  const lines: string[] = [
    `# ${task.title}`,
    '',
    `- **Task ID**: \`${task.id}\``,
    `- **Status**: ${task.status}`,
    `- **Model**: \`${task.modelUsed}\` (${task.providerAttribution})`,
    `- **Created**: ${task.createdAt}`,
    `- **Updated**: ${task.updatedAt}`,
    task.executionDurationMs !== undefined
      ? `- **Execution Duration**: ${task.executionDurationMs} ms`
      : null,
    task.retryCount !== undefined
      ? `- **Evaluation Retries**: ${task.retryCount}`
      : null,
    task.irysReceipt
      ? `- **Irys Receipt**: \`${task.irysReceipt.txId}\` (${task.irysReceipt.gatewayUrl})`
      : null,
    '',
    '## Problem Statement',
    task.prompt,
    '',
  ].filter((x): x is string => x !== null);

  if (task.finalSynthesis) {
    lines.push('## Final Structured Synthesis', '');
    lines.push('### Verified Information');
    lines.push(
      ...(task.finalSynthesis.verifiedInformation.length > 0
        ? task.finalSynthesis.verifiedInformation.map((v) => `- ${v}`)
        : ['- None verified']),
    );
    lines.push('', '### Reasoned Analysis');
    lines.push(
      ...(task.finalSynthesis.reasonedAnalysis.length > 0
        ? task.finalSynthesis.reasonedAnalysis.map((r) => `- ${r}`)
        : ['- None recorded']),
    );
    lines.push('', '### Unverified Assumptions & Gaps');
    lines.push(
      ...(task.finalSynthesis.unverifiedAssumptions.length > 0
        ? task.finalSynthesis.unverifiedAssumptions.map((u) => `- ${u}`)
        : ['- None recorded']),
    );
    lines.push('', '### Recommendations');
    lines.push(
      ...(task.finalSynthesis.recommendations.length > 0
        ? task.finalSynthesis.recommendations.map((rec) => `- ${rec}`)
        : ['- None recorded']),
    );
    lines.push('', '### Limitations');
    lines.push(
      ...(task.finalSynthesis.limitations.length > 0
        ? task.finalSynthesis.limitations.map((l) => `- ${l}`)
        : ['- None recorded']),
    );
    lines.push('');
  }

  if (task.researchOutput) {
    lines.push('## Research Findings', '', task.researchOutput.overview, '');
    for (const f of task.researchOutput.findings) {
      lines.push(
        `- **[${f.verificationStatus}]** ${f.claim} — _Basis_: ${f.sourceContext} (${f.notes})`,
      );
    }
    lines.push('');
  }

  if (task.analysisOutput) {
    lines.push(
      '## Analysis Synthesis',
      '',
      task.analysisOutput.executiveSummary,
      '',
    );
    if (task.analysisOutput.risks?.length) {
      lines.push('### Risks');
      for (const r of task.analysisOutput.risks) {
        lines.push(`- **[${r.severity}]** ${r.risk} — Mitigation: ${r.mitigation}`);
      }
      lines.push('');
    }
  }

  if (task.evaluationOutput) {
    lines.push(
      '## Evaluation Audit',
      '',
      `- **Completeness**: ${task.evaluationOutput.completeness}`,
      `- **Consistency**: ${task.evaluationOutput.consistency}`,
      `- **Source Quality**: ${task.evaluationOutput.sourceQuality}`,
      `- **Summary**: ${task.evaluationOutput.assessmentSummary}`,
      `- **Recommendation**: ${task.evaluationOutput.recommendation}`,
      '',
    );
  }

  if (task.handoffs?.length) {
    lines.push('## Agent Handoffs', '');
    for (const h of task.handoffs) {
      lines.push(
        `- ${h.timestamp}: ${h.fromAgentName} -> ${h.toAgentName} (${h.reason}) [Blackboard v${h.blackboardVersion}]`,
      );
    }
    lines.push('');
  }

  triggerDownload(
    `${task.id}-report.md`,
    lines.join('\n'),
    'text/markdown;charset=utf-8',
  );
}
