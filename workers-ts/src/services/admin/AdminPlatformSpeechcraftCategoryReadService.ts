import { and, eq, sql } from "drizzle-orm";
import { withTx, type Container } from "@/lib/di";
import { legacyCategory } from "@/models/schema";
import { NotFoundException, ValidateException } from "@/utils/errors";

/** Only the existing platform category scope (owner=0/type=0/group=1).
 * No caller-selected owner, feedback table, user, provider or mutations. */
export class AdminPlatformSpeechcraftCategoryReadService {
  constructor(private readonly container:Container){}
  async detail(id:number){
    if(!Number.isSafeInteger(id) || id<=0 || id>2_147_483_647)throw new ValidateException("分类ID无效");
    return withTx(this.container,async tx=>{
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      const [row]=await tx.select({id:legacyCategory.id,name:legacyCategory.name,sort:legacyCategory.sort})
        .from(legacyCategory).where(and(eq(legacyCategory.id,id),eq(legacyCategory.ownerId,0),
          eq(legacyCategory.type,0),eq(legacyCategory.group,1))).limit(1);
      if(!row)throw new NotFoundException("话术分类不存在");
      return row;
    });
  }
}
