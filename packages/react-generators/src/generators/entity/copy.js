import { inlineOf } from './naming.js';

const ES_GENDER = Object.freeze({
  m: { new: 'Nuevo', article: 'Los', none: 'Ningún', this: 'este', pronoun: 'lo', one: 'un nuevo' },
  f: { new: 'Nueva', article: 'Las', none: 'Ninguna', this: 'esta', pronoun: 'la', one: 'una nueva' },
});

const capitalize = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** A field's or an action's label in `locale` (labelEn, labelEs, labelZh). */
const labelIn = (item, locale) => item[`label${capitalize(locale)}`];

const fieldCopy = (fields, locale) => ({
  fields: Object.fromEntries(fields.map((field) => [field.name, labelIn(field, locale)])),
  ...(fields.some((field) => field.options.length)
    ? {
        options: Object.fromEntries(
          fields.filter((field) => field.options.length).map((field) => [field.name, field.optionLabels[locale]]),
        ),
      }
    : {}),
});

const actionCopy = (actions, locale) =>
  actions.length
    ? {
        actions: Object.fromEntries(actions.map((action) => [action.key, labelIn(action, locale)])),
      }
    : {};

const deleteLabelOf = (catalogLabels, locale) => {
  const renamed = catalogLabels.find((action) => action.id === 'delete');
  return renamed && labelIn(renamed, locale);
};

const CONFIRM_DESCRIPTIONS = Object.freeze({
  replace: {
    en: (singular) => `A new ${singular} with the same data replaces it, and this one stops working right away.`,
    es: (singular, gender) =>
      `${capitalize(gender.one)} ${singular} con los mismos datos ${gender.pronoun} reemplaza, y ${gender.this} deja de funcionar de inmediato.`,
    zh: (singular) => `一个数据相同的新${singular}会取代它，当前这个会立即停止工作。`,
  },
  call: {
    en: () => 'It runs on the server right away.',
    es: () => 'Se ejecuta en el servidor de inmediato.',
    zh: () => '它会立即在服务器上运行。',
  },
});

const confirmable = (actions) => actions.filter((action) => CONFIRM_DESCRIPTIONS[action.kind]);

const confirmCopyEn = (actions, singular) =>
  Object.fromEntries(
    confirmable(actions).map((action) => [
      `${action.key}Confirm`,
      { title: `${action.labelEn} this ${singular}?`, description: CONFIRM_DESCRIPTIONS[action.kind].en(singular) },
    ]),
  );

const confirmCopyEs = (actions, singular, gender) =>
  Object.fromEntries(
    confirmable(actions).map((action) => [
      `${action.key}Confirm`,
      {
        title: `¿${capitalize(inlineOf(action.labelEs))} ${gender.this} ${singular}?`,
        description: CONFIRM_DESCRIPTIONS[action.kind].es(singular, gender),
      },
    ]),
  );

/** The English copy of one entity. */
export const entityCopyEn = ({ labels, fields, actions, catalogLabels = [] }) => {
  const singular = inlineOf(labels.singularEn);
  const plural = inlineOf(labels.pluralEn);
  const deleteLabel = deleteLabelOf(catalogLabels, 'en') || 'Delete';
  return {
    singular: labels.singularEn,
    plural: labels.pluralEn,
    description: labels.descriptionEn || `The ${plural} of your organization.`,
    new: `New ${singular}`,
    create: `Create ${singular}`,
    searchPlaceholder: `Search ${plural}`,
    emptyTitle: `No ${plural} yet`,
    emptyDescription: `The ${plural} you create appear here.`,
    filteredEmptyTitle: `No ${plural} match these filters`,
    notFound: `This ${singular} does not exist, or you cannot see it.`,
    backToList: `Back to ${plural}`,
    quickAddHint: `Opens the form for a new ${singular}`,
    tabDetails: 'Details',
    requiredMissing: 'Fill in: {fields}',
    actionFailed: 'That did not work. Try again.',
    deleteConfirm: {
      title: `${deleteLabel} this ${singular}?`,
      action: deleteLabel,
      description: `It leaves the list and can no longer be used.`,
    },
    ...confirmCopyEn(actions, singular),
    ...fieldCopy(fields, 'en'),
    ...actionCopy([...catalogLabels, ...actions], 'en'),
  };
};

/** The Spanish copy of one entity; `gender` (m|f) agrees the articles with the noun. */
export const entityCopyEs = ({ labels, fields, actions, catalogLabels = [] }) => {
  const gender = ES_GENDER[labels.genderEs] || ES_GENDER.m;
  const singular = inlineOf(labels.singularEs);
  const plural = inlineOf(labels.pluralEs);
  const deleteLabel = deleteLabelOf(catalogLabels, 'es') || 'Eliminar';
  return {
    singular: labels.singularEs,
    plural: labels.pluralEs,
    description: labels.descriptionEs || `${gender.article} ${plural} de tu organización.`,
    new: `${gender.new} ${singular}`,
    create: `Crear ${singular}`,
    searchPlaceholder: `Buscar ${plural}`,
    emptyTitle: `Aún no hay ${plural}`,
    emptyDescription: `${gender.article} ${plural} que crees aparecen aquí.`,
    filteredEmptyTitle: `${gender.none} ${singular} coincide con estos filtros`,
    notFound: `${capitalize(gender.this)} ${singular} no existe, o no tienes acceso.`,
    backToList: `Volver a ${plural}`,
    quickAddHint: `Abre el formulario de ${gender.one} ${singular}`,
    tabDetails: 'Detalles',
    requiredMissing: 'Completa: {fields}',
    actionFailed: 'No se pudo completar. Inténtalo de nuevo.',
    deleteConfirm: {
      title: `¿${deleteLabel} ${gender.this} ${singular}?`,
      action: deleteLabel,
      description: 'Sale de la lista y ya no se puede usar.',
    },
    ...confirmCopyEs(actions, singular, gender),
    ...fieldCopy(fields, 'es'),
    ...actionCopy([...catalogLabels, ...actions], 'es'),
  };
};

const confirmCopyZh = (actions, singular) =>
  Object.fromEntries(
    confirmable(actions).map((action) => [
      `${action.key}Confirm`,
      { title: `要${action.labelZh}此${singular}吗？`, description: CONFIRM_DESCRIPTIONS[action.kind].zh(singular) },
    ]),
  );

/** The Chinese (zh-CN) copy of one entity: no articles or gender, nouns stay as given. */
export const entityCopyZh = ({ labels, fields, actions, catalogLabels = [] }) => {
  const singular = labels.singularZh;
  const plural = labels.pluralZh;
  const deleteLabel = deleteLabelOf(catalogLabels, 'zh') || '删除';
  return {
    singular: labels.singularZh,
    plural: labels.pluralZh,
    description: labels.descriptionZh || `你的组织的${plural}。`,
    new: `新建${singular}`,
    create: `创建${singular}`,
    searchPlaceholder: `搜索${plural}`,
    emptyTitle: `还没有${plural}`,
    emptyDescription: `你创建的${plural}会显示在这里。`,
    filteredEmptyTitle: `没有符合这些筛选条件的${plural}`,
    notFound: `此${singular}不存在，或你无权查看。`,
    backToList: `返回${plural}`,
    quickAddHint: `打开新建${singular}的表单`,
    tabDetails: '详情',
    requiredMissing: '请填写：{fields}',
    actionFailed: '操作未成功，请重试。',
    deleteConfirm: {
      title: `要${deleteLabel}此${singular}吗？`,
      action: deleteLabel,
      description: '它会从列表中移除，并且无法再使用。',
    },
    ...confirmCopyZh(actions, singular),
    ...fieldCopy(fields, 'zh'),
    ...actionCopy([...catalogLabels, ...actions], 'zh'),
  };
};

/** Words every record shares; a later entity finds them already there. */
export const COMMON_COPY = Object.freeze({
  en: {
    cancel: 'Cancel',
    close: 'Close',
    untitled: 'Untitled',
    options: 'Options',
    copied: 'Copied',
    copyLink: 'Copy link',
    linkCopied: 'Link copied',
    yes: 'Yes',
    no: 'No',
  },
  es: {
    cancel: 'Cancelar',
    close: 'Cerrar',
    untitled: 'Sin título',
    options: 'Opciones',
    copied: 'Copiado',
    copyLink: 'Copiar enlace',
    linkCopied: 'Enlace copiado',
    yes: 'Sí',
    no: 'No',
  },
  zh: {
    cancel: '取消',
    close: '关闭',
    untitled: '未命名',
    options: '选项',
    copied: '已复制',
    copyLink: '复制链接',
    linkCopied: '链接已复制',
    yes: '是',
    no: '否',
  },
});
