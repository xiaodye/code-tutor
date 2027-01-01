-- 一次性数据迁移：知识图谱改为按登录用户隔离，旧的全局共享图谱数据无法归属到任何用户。
-- 影响范围：清空 concept_nodes；learning_evidences 与 concept_edges 通过现有外键 ON DELETE CASCADE 一并删除。
-- 不可逆后果：所有旧版本共享知识图谱节点、证据链与依赖边会被永久删除；执行前应先备份。
-- 新用户首次访问图谱时会按用户自动写入演示种子，互不影响。

DELETE FROM "concept_nodes";
