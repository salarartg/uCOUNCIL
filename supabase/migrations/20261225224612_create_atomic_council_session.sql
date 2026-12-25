-- Creates a session and its selected council-member snapshots atomically.
-- SECURITY INVOKER is intentional: the caller's JWT and existing RLS policies
-- remain the authorization boundary. No service_role or RLS bypass is used.

CREATE OR REPLACE FUNCTION public.create_council_session(
  p_workspace_id uuid,
  p_title text,
  p_research_question text,
  p_settings jsonb,
  p_execution_profile jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_settings jsonb := COALESCE(p_settings, '{}'::jsonb);
  v_execution_profile jsonb := COALESCE(p_execution_profile, '{}'::jsonb);
  v_chat jsonb;
  v_member_keys_json jsonb;
  v_member_keys text[];
  v_selected_count integer;
  v_snapshot_count integer;
  v_session public.council_sessions;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  IF p_workspace_id IS NULL THEN
    RAISE EXCEPTION 'workspace_id is required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id AND wm.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Workspace access denied' USING ERRCODE = '42501';
  END IF;

  IF p_title IS NULL OR char_length(btrim(p_title)) < 1 OR char_length(btrim(p_title)) > 240 THEN
    RAISE EXCEPTION 'Title must contain 1 to 240 characters' USING ERRCODE = '22023';
  END IF;

  IF p_research_question IS NULL OR char_length(btrim(p_research_question)) < 1
     OR char_length(btrim(p_research_question)) > 20000 THEN
    RAISE EXCEPTION 'Research question must contain 1 to 20000 characters' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_chat := v_settings -> 'chat';
  IF jsonb_typeof(v_chat) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'settings.chat must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_member_keys_json := v_chat -> 'selected_member_keys';
  IF jsonb_typeof(v_member_keys_json) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'settings.chat.selected_member_keys must be an array' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_member_keys_json) AS item(value)
    WHERE jsonb_typeof(item.value) IS DISTINCT FROM 'string'
  ) THEN
    RAISE EXCEPTION 'selected_member_keys must contain only strings' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(
    array_agg(item.value ORDER BY item.ordinality),
    ARRAY[]::text[]
  )
  INTO v_member_keys
  FROM jsonb_array_elements_text(v_member_keys_json)
       WITH ORDINALITY AS item(value, ordinality);

  IF cardinality(v_member_keys) < 1 OR cardinality(v_member_keys) > 6 THEN
    RAISE EXCEPTION 'Select between one and six specialists' USING ERRCODE = '22023';
  END IF;

  IF cardinality(v_member_keys) <> (
    SELECT count(DISTINCT selected.member_key)
    FROM unnest(v_member_keys) AS selected(member_key)
  ) THEN
    RAISE EXCEPTION 'selected_member_keys must not contain duplicates' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_execution_profile) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'execution_profile must be a JSON object' USING ERRCODE = '22023';
  END IF;

  SELECT count(*)
  INTO v_selected_count
  FROM public.council_members cm
  WHERE cm.workspace_id = p_workspace_id
    AND cm.is_enabled = true
    AND cm.member_type = 'specialist'
    AND cm.member_key = ANY(v_member_keys);

  IF v_selected_count <> cardinality(v_member_keys) THEN
    RAISE EXCEPTION 'One or more selected specialists are missing, disabled, or outside this workspace'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.council_sessions (
    workspace_id, created_by, title, research_question, status, settings
  )
  VALUES (
    p_workspace_id, v_user_id, btrim(p_title), btrim(p_research_question), 'draft', v_settings
  )
  RETURNING * INTO v_session;

  INSERT INTO public.session_council_members (
    workspace_id, session_id, member_id, member_key, display_name, member_type,
    specialties_snapshot, model_routes_snapshot, instruction_snapshot, execution_snapshot
  )
  SELECT
    cm.workspace_id,
    v_session.id,
    cm.id,
    cm.member_key,
    cm.display_name,
    cm.member_type,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'specialty', jsonb_build_object(
            'id', sp.id,
            'specialty_key', sp.specialty_key,
            'name', sp.name,
            'description', sp.description
          ),
          'proficiency', links.proficiency,
          'notes', links.notes
        )
        ORDER BY sp.name
      )
      FROM public.council_member_specialties links
      JOIN public.council_specialties sp
        ON sp.id = links.specialty_id AND sp.workspace_id = links.workspace_id
      WHERE links.workspace_id = cm.workspace_id AND links.member_id = cm.id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'task_type', routes.task_type,
          'priority', routes.priority,
          'is_enabled', routes.is_enabled,
          'routing_options', routes.routing_options,
          'model', jsonb_build_object(
            'id', models.id,
            'model_key', models.model_key,
            'provider', models.provider,
            'model_name', models.model_name
          )
        )
        ORDER BY routes.priority, routes.task_type
      )
      FROM public.council_member_model_routes routes
      JOIN public.council_models models
        ON models.id = routes.model_id AND models.workspace_id = routes.workspace_id
      WHERE routes.workspace_id = cm.workspace_id AND routes.member_id = cm.id
    ), '[]'::jsonb),
    cm.system_instruction,
    v_execution_profile
  FROM public.council_members cm
  WHERE cm.workspace_id = p_workspace_id
    AND cm.is_enabled = true
    AND cm.member_type = 'specialist'
    AND cm.member_key = ANY(v_member_keys)
  ORDER BY cm.sort_order, cm.member_key;

  GET DIAGNOSTICS v_snapshot_count = ROW_COUNT;
  IF v_snapshot_count <> cardinality(v_member_keys) THEN
    RAISE EXCEPTION 'Could not snapshot every selected specialist' USING ERRCODE = '23514';
  END IF;

  RETURN jsonb_build_object('session', to_jsonb(v_session));
END;
$function$;

REVOKE ALL ON FUNCTION public.create_council_session(uuid, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_council_session(uuid, text, text, jsonb, jsonb) TO authenticated;

COMMENT ON FUNCTION public.create_council_session(uuid, text, text, jsonb, jsonb)
IS 'Creates a draft council session and selected member snapshots in one transaction under the caller RLS context.';