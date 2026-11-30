const { AppError } = require('../utils/AppError');
const { normalizeLanguageTag, toLegacyLanguageName } = require('../languages/language-tags');

function isoNow() {
  return new Date().toISOString();
}

const DEMO_MANAGER_ACTOR = 'Unauthenticated Demo Manager';

function nextDisplayId(database, tenant) {
  const year = new Date().getUTCFullYear();
  const organizationCode = tenant.organizationCode;
  const worksiteCode = tenant.worksiteCode;
  if (
    !/^[A-Z0-9_-]+$/.test(organizationCode)
    || !/^[A-Z0-9_-]+$/.test(worksiteCode)
  ) {
    throw new AppError(
      'Configured organization or worksite code cannot be used in incident references',
      500,
      'INVALID_TENANT_CODE',
    );
  }

  database.prepare(`
    INSERT INTO incident_reference_counters (
      organization_id, worksite_id, year, last_value
    ) VALUES (?, ?, ?, 1)
    ON CONFLICT(organization_id, worksite_id, year)
    DO UPDATE SET last_value = last_value + 1
  `).run(tenant.organizationId, tenant.worksiteId, year);

  const counter = database.prepare(`
    SELECT last_value
    FROM incident_reference_counters
    WHERE organization_id = ? AND worksite_id = ? AND year = ?
  `).get(tenant.organizationId, tenant.worksiteId, year);

  return `VS-${organizationCode}-${worksiteCode}-${year}-${String(counter.last_value).padStart(6, '0')}`;
}

class IncidentsRepository {
  constructor(database) {
    this.database = database;
  }

  create(values, tenant) {
    const now = isoNow();
    const suggestedRisk = values.suggestedRisk || {
      severity: 'Unassessed',
      likelihood: 'Unknown',
      confidence: 0,
      evidence: [],
      uncertainty: [],
    };
    const riskEvidenceJson = JSON.stringify(suggestedRisk.evidence);
    const riskUncertaintyJson = JSON.stringify(suggestedRisk.uncertainty);
    const riskExplanation = suggestedRisk.severity === 'Unassessed'
      ? 'Automated risk assessment is unassessed; a qualified safety officer must review this report.'
      : `AI-suggested risk: ${suggestedRisk.severity}; likelihood: ${suggestedRisk.likelihood}; confidence: ${Math.round(suggestedRisk.confidence * 100)}%. This is advisory and requires human review.`;
    const displayLanguage = normalizeLanguageTag(
      values.displayLanguage || values.language,
    ) || 'en';
    const compatibilityLanguage = toLegacyLanguageName(displayLanguage);
    const detectedLanguage = normalizeLanguageTag(values.detectedLanguage);
    const detectedStatus = detectedLanguage
      ? 'detected'
      : (values.languageDetectionStatus === 'uncertain' ? 'uncertain' : 'unknown');
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const displayId = nextDisplayId(this.database, tenant);
      const result = this.database.prepare(`
        INSERT INTO incidents (
          display_id, organization_id, worksite_id, original_transcript,
          normalized_summary, selected_language, hazard_category, hazard_category_id,
          issue_description, machine, department_id, team_id, location,
          mentioned_time, worker_name, anonymous, suggested_risk,
          suggested_likelihood, suggested_risk_confidence,
          suggested_risk_evidence, suggested_risk_uncertainty,
          risk_explanation, status, is_demo, display_language,
          detected_language, detected_language_confidence,
          detected_language_strategy, language_detection_status,
          normalized_summary_source, normalized_summary_provider,
          normalized_summary_generated_at, normalized_summary_status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, 'New', 1, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?)
      `).run(
        displayId,
        tenant.organizationId,
        tenant.worksiteId,
        values.originalTranscript,
        values.normalizedSummary || values.description || null,
        compatibilityLanguage,
        values.hazardCategory,
        values.hazardCategoryId,
        values.description || null,
        values.machine || null,
        values.departmentId || null,
        values.teamId || null,
        values.location || null,
        values.mentionedTime || null,
        values.anonymous ? null : (values.reporterName || null),
        values.anonymous ? 1 : 0,
        suggestedRisk.severity,
        suggestedRisk.likelihood,
        suggestedRisk.confidence,
        riskEvidenceJson,
        riskUncertaintyJson,
        riskExplanation,
        displayLanguage,
        detectedLanguage,
        values.detectedLanguageConfidence ?? null,
        values.detectedLanguageStrategy || null,
        detectedStatus,
        values.normalizedSummary ? 'client-submission' : null,
        values.normalizedSummary ? 'unverified-client-submission' : null,
        null,
        values.normalizedSummary ? 'unverified' : 'not_generated',
        now,
        now,
      );

      const incidentId = Number(result.lastInsertRowid);
      if (Array.isArray(values.translations)) {
        const insertTranslation = this.database.prepare(`
          INSERT INTO incident_translations (
            incident_id, organization_id, language_code, translated_text,
            provider, strategy, source_language, target_language,
            status, generation_timestamp
          ) VALUES (?, ?, ?, ?, 'unverified-client-submission',
            'client-provided-unverified', ?, ?, 'unverified', NULL)
          ON CONFLICT(incident_id, organization_id, language_code)
          DO UPDATE SET
            translated_text = excluded.translated_text,
            provider = excluded.provider,
            strategy = excluded.strategy,
            source_language = excluded.source_language,
            target_language = excluded.target_language,
            status = excluded.status
        `);
        for (const translation of values.translations) {
          insertTranslation.run(
            incidentId,
            tenant.organizationId,
            translation.languageCode,
            translation.translatedText,
            translation.sourceLanguage || null,
            translation.targetLanguage || translation.languageCode,
          );
        }
      }
      this.database.prepare(`
        INSERT INTO incident_history (
          organization_id, incident_id, event_type, from_value, to_value,
          details, actor, created_at
        ) VALUES (?, ?, 'CREATED', NULL, 'New',
          'Initial incident record created', 'system', ?)
      `).run(tenant.organizationId, incidentId, now);
      const incident = this.findById(incidentId, tenant);
      this.database.exec('COMMIT');
      return incident;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  findById(id, tenant, locale = 'en') {
    const numericId = Number(id);
    const identifierCondition = Number.isInteger(numericId) && numericId > 0
      ? 'i.id = ?'
      : 'i.display_id = ?';
    const value = Number.isInteger(numericId) && numericId > 0 ? numericId : id;
    const incident = this.database.prepare(`
      SELECT i.*, category.code AS hazard_category_code,
             COALESCE(localized.label, english.label, category.code)
               AS hazard_category_label,
             d.name AS departmentName, d.code AS departmentCode,
             t.name AS teamName, w.name AS worksiteName,
             o.code AS organizationCode
      FROM incidents i
      JOIN hazard_categories category ON category.id = i.hazard_category_id
      LEFT JOIN hazard_category_localizations localized
        ON localized.hazard_category_id = category.id AND localized.locale = ?
      LEFT JOIN hazard_category_localizations english
        ON english.hazard_category_id = category.id AND english.locale = 'en'
      LEFT JOIN departments d
        ON d.id = i.department_id AND d.organization_id = i.organization_id
      LEFT JOIN teams t
        ON t.id = i.team_id AND t.organization_id = i.organization_id
      JOIN worksites w
        ON w.id = i.worksite_id AND w.organization_id = i.organization_id
      JOIN organizations o ON o.id = i.organization_id
      WHERE ${identifierCondition}
        AND i.organization_id = ? AND i.worksite_id = ?
    `).get(locale, value, tenant.organizationId, tenant.worksiteId);

    if (!incident) return null;

    const history = this.database.prepare(`
      SELECT history.id, history.incident_id AS incidentId,
             history.event_type AS eventType,
             history.from_value AS fromValue, history.to_value AS toValue,
             history.details, history.actor, history.created_at AS createdAt
      FROM incident_history history
      JOIN incidents scopedIncident
        ON scopedIncident.id = history.incident_id
        AND scopedIncident.organization_id = history.organization_id
        AND scopedIncident.worksite_id = ?
      WHERE history.incident_id = ? AND history.organization_id = ?
      ORDER BY history.created_at ASC, history.id ASC
    `).all(tenant.worksiteId, incident.id, tenant.organizationId);

    const correctiveActions = this.database.prepare(`
      SELECT action.id, action.incident_id AS incidentId, action.title,
             action.instructions,
             action.assigned_team_id AS assignedTeamId,
             assignedTeam.name AS assignedTeamName,
             assignedDepartment.name AS assignedDepartmentName, action.status,
             action.deadline,
             action.resolution_details AS resolutionDetails,
             action.completed_at AS completedAt,
             action.created_at AS createdAt, action.updated_at AS updatedAt
      FROM corrective_actions action
      JOIN incidents scopedIncident
        ON scopedIncident.id = action.incident_id
        AND scopedIncident.organization_id = action.organization_id
        AND scopedIncident.worksite_id = ?
      LEFT JOIN teams assignedTeam
        ON assignedTeam.id = action.assigned_team_id
        AND assignedTeam.organization_id = action.organization_id
      LEFT JOIN departments assignedDepartment
        ON assignedDepartment.id = assignedTeam.department_id
        AND assignedDepartment.organization_id = action.organization_id
      WHERE action.incident_id = ? AND action.organization_id = ?
      ORDER BY action.created_at ASC, action.id ASC
    `).all(tenant.worksiteId, incident.id, tenant.organizationId);

    const translations = this.database.prepare(`
      SELECT language_code AS languageCode, translated_text AS translatedText,
             provider, strategy, source_language AS sourceLanguage,
             target_language AS targetLanguage, status,
             generation_timestamp AS generationTimestamp,
             created_at AS createdAt
      FROM incident_translations
      WHERE incident_id = ? AND organization_id = ?
        AND EXISTS (
          SELECT 1 FROM incidents scopedIncident
          WHERE scopedIncident.id = incident_translations.incident_id
            AND scopedIncident.organization_id = incident_translations.organization_id
            AND scopedIncident.worksite_id = ?
        )
      ORDER BY language_code ASC
    `).all(incident.id, tenant.organizationId, tenant.worksiteId);

    return { ...incident, history, correctiveActions, translations };
  }

  list(filters, tenant) {
    const conditions = ['i.organization_id = ?', 'i.worksite_id = ?'];
    const parameters = [tenant.organizationId, tenant.worksiteId];
    if (filters.status) {
      conditions.push('i.status = ?');
      parameters.push(filters.status);
    }
    if (filters.riskLevel) {
      conditions.push('i.suggested_risk = ?');
      parameters.push(filters.riskLevel);
    }
    if (filters.search) {
      const searchableColumns = [
        'i.display_id',
        'i.original_transcript',
        'i.normalized_summary',
        'i.issue_description',
        'i.hazard_category',
        'i.machine',
        'i.location',
      ];
      conditions.push(`(${searchableColumns
        .map((column) => `instr(lower(COALESCE(${column}, '')), lower(?)) > 0`)
        .join(' OR ')})`);
      parameters.push(...searchableColumns.map(() => filters.search));
    }
    if (filters.departmentId) {
      conditions.push('i.department_id = ?');
      parameters.push(filters.departmentId);
    }
    if (filters.teamId) {
      conditions.push('i.team_id = ?');
      parameters.push(filters.teamId);
    }
    if (filters.hazardCategoryId) {
      conditions.push('i.hazard_category_id = ?');
      parameters.push(filters.hazardCategoryId);
    }
    if (filters.language) {
      const displayLanguage = normalizeLanguageTag(filters.language);
      const compatibilityLanguage = toLegacyLanguageName(displayLanguage);
      conditions.push(
        '(i.display_language = ? OR i.selected_language = ? OR i.selected_language = ?)',
      );
      parameters.push(displayLanguage, compatibilityLanguage, displayLanguage);
    }
    if (filters.startDate) {
      conditions.push('i.created_at >= ?');
      parameters.push(filters.startDate);
    }
    if (filters.endDate) {
      conditions.push('i.created_at <= ?');
      parameters.push(filters.endDate);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const total = this.database.prepare(`
      SELECT COUNT(*) AS count FROM incidents i ${where}
    `).get(...parameters).count;

    const sortColumns = {
      createdAt: 'i.created_at',
      updatedAt: 'i.updated_at',
      status: 'i.status',
      riskLevel: 'i.suggested_risk',
    };
    const sortColumn = sortColumns[filters.sortBy];
    const sortOrder = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';
    const offset = (filters.page - 1) * filters.limit;
    const rows = this.database.prepare(`
      SELECT i.*, category.code AS hazard_category_code,
             COALESCE(localized.label, english.label, category.code)
               AS hazard_category_label,
             d.name AS departmentName, d.code AS departmentCode,
             t.name AS teamName, w.name AS worksiteName,
             o.code AS organizationCode
      FROM incidents i
      JOIN hazard_categories category ON category.id = i.hazard_category_id
      LEFT JOIN hazard_category_localizations localized
        ON localized.hazard_category_id = category.id AND localized.locale = ?
      LEFT JOIN hazard_category_localizations english
        ON english.hazard_category_id = category.id AND english.locale = 'en'
      LEFT JOIN departments d
        ON d.id = i.department_id AND d.organization_id = i.organization_id
      LEFT JOIN teams t
        ON t.id = i.team_id AND t.organization_id = i.organization_id
      JOIN worksites w
        ON w.id = i.worksite_id AND w.organization_id = i.organization_id
      JOIN organizations o ON o.id = i.organization_id
      ${where}
      ORDER BY ${sortColumn} ${sortOrder}, i.id ${sortOrder}
      LIMIT ? OFFSET ?
    `).all(filters.locale || 'en', ...parameters, filters.limit, offset);

    return {
      data: rows,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(total / filters.limit),
      },
    };
  }

  updateStatus(id, status, reason, tenant) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const incident = this.findById(id, tenant);
      if (!incident) {
        this.database.exec('ROLLBACK');
        return null;
      }

      const allowed = {
        New: ['Pending', 'In Progress'],
        Pending: ['In Progress', 'Resolved'],
        'In Progress': ['Resolved'],
        Resolved: [],
      };
      if (!allowed[incident.status].includes(status)) {
        throw new AppError(
          `Status transition from ${incident.status} to ${status} is not allowed`,
          409,
          'INVALID_STATUS_TRANSITION',
        );
      }

      const now = isoNow();
      this.database.prepare(`
        UPDATE incidents
        SET status = ?, updated_at = ?
        WHERE id = ? AND organization_id = ? AND worksite_id = ?
      `).run(
        status,
        now,
        incident.id,
        tenant.organizationId,
        tenant.worksiteId,
      );

      this.database.prepare(`
        INSERT INTO incident_history (
          organization_id, incident_id, event_type, from_value, to_value,
          details, actor, created_at
        ) VALUES (?, ?, 'STATUS_CHANGED', ?, ?, ?, ?, ?)
      `).run(
        tenant.organizationId,
        incident.id,
        incident.status,
        status,
        reason || 'Incident status updated',
        DEMO_MANAGER_ACTOR,
        now,
      );
      const updatedIncident = this.findById(incident.id, tenant);
      this.database.exec('COMMIT');
      return updatedIncident;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  findCorrectiveAction(incidentId, actionId, tenant) {
    return this.database.prepare(`
      SELECT action.id, action.incident_id AS incidentId, action.title,
             action.instructions, action.assigned_team_id AS assignedTeamId,
             team.name AS assignedTeamName,
             department.name AS assignedDepartmentName,
             action.status, action.deadline,
             action.resolution_details AS resolutionDetails,
             action.completed_at AS completedAt,
             action.created_at AS createdAt, action.updated_at AS updatedAt
      FROM corrective_actions action
      JOIN incidents scopedIncident
        ON scopedIncident.id = action.incident_id
        AND scopedIncident.organization_id = action.organization_id
        AND scopedIncident.worksite_id = ?
      LEFT JOIN teams team
        ON team.id = action.assigned_team_id
        AND team.organization_id = action.organization_id
      LEFT JOIN departments department
        ON department.id = team.department_id
        AND department.organization_id = action.organization_id
      WHERE action.id = ? AND action.incident_id = ?
        AND action.organization_id = ?
    `).get(tenant.worksiteId, actionId, incidentId, tenant.organizationId);
  }

  createCorrectiveAction(incidentId, values, tenant) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const incident = this.findById(incidentId, tenant);
      if (!incident) {
        this.database.exec('ROLLBACK');
        return null;
      }

      const now = isoNow();
      const result = this.database.prepare(`
        INSERT INTO corrective_actions (
          organization_id, incident_id, title, instructions,
          assigned_team_id, status, deadline, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'New', ?, ?, ?)
      `).run(
        tenant.organizationId,
        incident.id,
        values.title,
        values.instructions,
        values.assignedTeamId || null,
        values.deadline || null,
        now,
        now,
      );
      const actionId = Number(result.lastInsertRowid);
      this.database.prepare(`
        INSERT INTO incident_history (
          organization_id, incident_id, event_type, from_value, to_value,
          details, actor, created_at
        ) VALUES (?, ?, 'CORRECTIVE_ACTION_CREATED', NULL, 'New', ?, ?, ?)
      `).run(
        tenant.organizationId,
        incident.id,
        JSON.stringify({
          actionId,
          title: values.title,
          assignedTeamId: values.assignedTeamId || null,
          deadline: values.deadline || null,
        }),
        DEMO_MANAGER_ACTOR,
        now,
      );

      const action = this.findCorrectiveAction(
        incident.id,
        actionId,
        tenant,
      );
      this.database.exec('COMMIT');
      return action;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  updateCorrectiveActionStatus(incidentId, actionId, status, tenant) {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const incident = this.findById(incidentId, tenant);
      if (!incident) {
        this.database.exec('ROLLBACK');
        return null;
      }
      const action = this.findCorrectiveAction(
        incident.id,
        actionId,
        tenant,
      );
      if (!action) {
        this.database.exec('ROLLBACK');
        return null;
      }
      if (action.status === status) {
        throw new AppError(
          'Corrective action already has this status',
          409,
          'CORRECTIVE_ACTION_STATUS_UNCHANGED',
        );
      }

      const now = isoNow();
      this.database.prepare(`
        UPDATE corrective_actions
        SET status = ?, completed_at = ?, updated_at = ?
        WHERE id = ? AND incident_id = ? AND organization_id = ?
          AND EXISTS (
            SELECT 1 FROM incidents scopedIncident
            WHERE scopedIncident.id = corrective_actions.incident_id
              AND scopedIncident.organization_id = corrective_actions.organization_id
              AND scopedIncident.worksite_id = ?
          )
      `).run(
        status,
        status === 'Resolved' ? now : null,
        now,
        actionId,
        incident.id,
        tenant.organizationId,
        tenant.worksiteId,
      );
      this.database.prepare(`
        INSERT INTO incident_history (
          organization_id, incident_id, event_type, from_value, to_value,
          details, actor, created_at
        ) VALUES (?, ?, 'CORRECTIVE_ACTION_STATUS_CHANGED', ?, ?, ?, ?, ?)
      `).run(
        tenant.organizationId,
        incident.id,
        action.status,
        status,
        JSON.stringify({ actionId, title: action.title }),
        DEMO_MANAGER_ACTOR,
        now,
      );

      const updatedAction = this.findCorrectiveAction(
        incident.id,
        actionId,
        tenant,
      );
      this.database.exec('COMMIT');
      return updatedAction;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}

module.exports = { IncidentsRepository };
