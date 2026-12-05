/** Fixture-only module; the production resolver is W AdminPermissionService. */
export function requiredAdminPermission(_method:string,_path:string):string|null {throw Error('test_fixture_no_permissions');}
