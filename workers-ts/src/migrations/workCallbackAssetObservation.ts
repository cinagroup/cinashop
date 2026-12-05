/** Uninstalled observation only. Neither the admin attachment scope nor the R2
 * object metadata establishes tenant ownership or permission. */
export interface AssetObservationBinding { owner:string; assetOrigin:string }
export function renderAssetObservationCandidate(binding:AssetObservationBinding):string {
 const owner=binding.owner,origin=binding.assetOrigin;
 if(typeof owner!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(owner)||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/u.test(origin))throw Error('asset_binding_invalid');
 let parsed:URL;try{parsed=new URL(origin);}catch{throw Error('asset_binding_invalid');}
 if(parsed.origin!==origin||!parsed.hostname||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)throw Error('asset_binding_invalid');
 return `
CREATE FUNCTION public.wcb_channel_asset_observe_candidate_v1(p_hold_id uuid,p_index integer) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $asset$
DECLARE a jsonb; s jsonb; doc jsonb; author jsonb; items jsonb; item jsonb; src text; path text; typ text; source_hash text; source_origin text; aid bigint; r public.system_attachment%ROWTYPE; size_text text; mime text;
BEGIN
 IF p_hold_id IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 8 THEN RAISE EXCEPTION 'asset request invalid' USING ERRCODE='22023'; END IF;
 a:=public.wcb_channel_welcome_author_candidate_v1(p_hold_id);
 IF a->'holdId' IS DISTINCT FROM to_jsonb(p_hold_id::text) OR a->'authorization' IS DISTINCT FROM to_jsonb('HOLD'::text) OR a->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb OR a->'version' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'asset author mismatch' USING ERRCODE='23514';END IF;
 IF a->>'kind'='unavailable' AND a->>'reason'='source_held' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','source_held','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF a->>'kind' IS DISTINCT FROM 'observed' OR jsonb_typeof(a->'authorText') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'corpId') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'eventId') IS DISTINCT FROM 'number' OR jsonb_typeof(a->'authorHash') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'asset author mismatch' USING ERRCODE='23514';END IF;
 IF (a->>'authorText' IS JSON OBJECT WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RAISE EXCEPTION 'asset author invalid' USING ERRCODE='23514';END IF;
 doc:=(a->>'authorText')::jsonb;author:=doc->'author';
 IF author->'welcome_type'='0'::jsonb THEN source_origin:='inline';source_hash:=a->>'authorHash';items:=author->'welcome_words'->'attachments';
 ELSIF author->'welcome_type'='1'::jsonb THEN
  s:=public.wcb_channel_inherited_selection_candidate_v1(p_hold_id);
  IF s->>'kind'='unavailable' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','inherited_unavailable','holdId',p_hold_id::text,'authorization','HOLD'); END IF;
  IF s->>'kind' IS DISTINCT FROM 'observed' OR s->'holdId' IS DISTINCT FROM a->'holdId' OR s->'corpId' IS DISTINCT FROM a->'corpId' OR s->'eventId' IS DISTINCT FROM a->'eventId' OR s->'authorHash' IS DISTINCT FROM a->'authorHash' OR s->'authorization' IS DISTINCT FROM '"HOLD"'::jsonb OR s->'requiresTrustedTransactionVerification' IS DISTINCT FROM 'true'::jsonb OR s->>'origin' IS DISTINCT FROM 'inherited' THEN RAISE EXCEPTION 'asset inherited mismatch' USING ERRCODE='23514';END IF;
  IF s->>'branch'='none' OR s->'selected'='null'::jsonb OR s->'selected'->'attachmentsText'='null'::jsonb THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_missing','holdId',p_hold_id::text,'authorization','HOLD');END IF;
  IF (s->'selected'->>'attachmentsText' IS JSON ARRAY WITH UNIQUE KEYS) IS DISTINCT FROM true THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_invalid','holdId',p_hold_id::text,'authorization','HOLD');END IF;
  items:=(s->'selected'->>'attachmentsText')::jsonb;source_origin:='inherited';source_hash:=s->>'sourceSnapshotHash';
 ELSE RAISE EXCEPTION 'asset author type invalid' USING ERRCODE='23514';END IF;
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_missing','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF p_index>=jsonb_array_length(items) THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_missing','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 item:=items->p_index;typ:=item->>'msgtype';
 IF typ='image' THEN src:=item->'image'->>'pic_url'; ELSIF typ='miniprogram' THEN src:=item->'miniprogram'->>'pic_url'; ELSIF typ='video' THEN src:=item->'video'->>'url'; ELSIF typ='file' THEN src:=item->'file'->>'url'; ELSE RETURN jsonb_build_object('version',1,'kind','unavailable','reason','unsupported_kind','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF src IS NULL THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_invalid','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 IF left(src,length('${origin}'))='${origin}' THEN path:=substring(src FROM length('${origin}')+1);ELSE path:=src;END IF;
 IF path !~ '^/api/assets/[1-9][0-9]{0,9}$' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','external_or_signed_reference','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 aid:=substring(path FROM 13)::bigint;
 IF aid>2147483647 THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_missing','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 SELECT * INTO r FROM public.system_attachment WHERE att_id=aid::integer FOR SHARE;
 IF r.att_id IS NULL OR r.type IS DISTINCT FROM 1 OR r.relation_id<>0 OR r.module_type<>1 OR r.image_type<>8 OR r.att_dir IS DISTINCT FROM path OR r.name !~ '^attachments/admin/1/[0-9]{4}/[0-9]{2}/[0-9a-f-]{36}[.](jpg|png|webp|gif|mp4)$' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_unavailable','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 size_text:=rtrim(r.att_size);mime:=rtrim(r.att_type);
 IF size_text !~ '^[1-9][0-9]{0,7}$' OR size_text::bigint>20971520 OR mime !~ '^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$' THEN RETURN jsonb_build_object('version',1,'kind','unavailable','reason','attachment_invalid','holdId',p_hold_id::text,'authorization','HOLD');END IF;
 RETURN jsonb_build_object('version',1,'kind','observed','holdId',p_hold_id::text,'corpId',a->'corpId','eventId',a->'eventId','authorHash',a->'authorHash','origin',source_origin,'sourceSnapshotHash',source_hash,'attachmentIndex',p_index,'attachmentKind',typ,'sourceRef',src,'attachmentId',r.att_id,'objectKey',r.name,'size',size_text::integer,'contentType',mime,'authorization','HOLD','requiresTrustedTransactionVerification',true);
END $asset$;
REVOKE ALL ON FUNCTION public.wcb_channel_asset_observe_candidate_v1(uuid,integer) FROM PUBLIC;
ALTER FUNCTION public.wcb_channel_asset_observe_candidate_v1(uuid,integer) OWNER TO "${owner}";
`;
}
